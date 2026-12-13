import "server-only";

import { Prisma } from "@/generated/prisma/client";
import type {
  LegalAcceptanceSource,
  LegalActorRole,
  LegalDocumentCode,
} from "@/generated/prisma/enums";
import { recordAuditEvent } from "@/server/audit/audit-log";
import { getDatabase } from "@/server/db/client";
import { logger } from "@/lib/logging/logger";

import { documentsRequiredFor, type RequiredLegalDocument } from "./requirements";
import { legalActorRoleFor, resolveLegalActorRole, type LegalCapacityLinks } from "./actor-role";
import type { Actor } from "@/server/auth/actor";

/**
 * Writes and reads the legal acceptance evidence described in docs/legal/
 * PHASE_2_LEGAL_ACCEPTANCE_SCHEMA_PROPOSAL.md (§4–§9). Nothing here takes a subject, role, document
 * code, version, fingerprint, locale or timestamp from a browser: the tick is the only client input,
 * and every stored value is re-derived from the session actor and the server-only registry. The
 * database guardrails this mirrors live in .local/tmp/legal-acceptance-guardrails.prepared.sql
 * (`PREPARED — NOT APPLIED`); the two named failures below are that file's exception messages.
 */

/** One person's own acceptance history, keyed by capacity so one role never satisfies another. */
export type LegalAcceptanceRecord = {
  roleAtAcceptance: LegalActorRole;
  documentCode: LegalDocumentCode;
  documentVersion: string;
  documentFingerprint: string;
  locale: string;
  source: LegalAcceptanceSource;
  acceptedAt: Date;
};

export type SubjectLegalAcceptances = Record<LegalActorRole, LegalAcceptanceRecord[]>;

export interface LegalAcceptanceInput {
  /** The authenticated actor's own id, copied from the session. Never a form value. */
  subjectReference: string;
  roleAtAcceptance: LegalActorRole;
  source: LegalAcceptanceSource;
  locale: string;
  /** When the person ticked, taken from the server clock inside the request. */
  acceptedAt: Date;
  /** Defaults to everything the role requires; anything outside that set is not a document the role can accept. */
  documentCodes?: readonly string[];
}

export type LegalAcceptanceOutcome = {
  documentCode: string;
  status: "recorded" | "alreadyRecorded" | "skipped";
  /** Only ever `not_published`: a draft is never evidence, so it is never recorded (§8.3). */
  reason?: "not_published";
};

/**
 * A write that the database refused in a way the caller has to act on. The transaction is already
 * aborted when this is thrown — PostgreSQL refuses further statements in an aborted transaction — so
 * the service never continues past a failure and never "skips" a document.
 */
export class LegalAcceptanceConflictError extends Error {
  readonly retriable = true;

  constructor(
    readonly reason: "duplicate" | "unknown_subject" | "serialization",
    readonly documentCode: string,
    cause?: unknown,
  ) {
    super(
      reason === "duplicate"
        ? "legal_acceptance_duplicate"
        : reason === "unknown_subject"
          ? "legal_acceptances_unknown_subject"
          : "legal_acceptance_serialization",
      { cause },
    );
    this.name = "LegalAcceptanceConflictError";
  }
}

/** A mutation attempt against append-only evidence: an implementation defect, never a user state. */
export class LegalAcceptanceImmutableError extends Error {
  readonly retriable = false;

  constructor(
    readonly documentCode: string,
    cause?: unknown,
  ) {
    super("legal_acceptances_immutable", { cause });
    this.name = "LegalAcceptanceImmutableError";
  }
}

/**
 * Records one capacity's acceptance of its required documents inside the caller's transaction, which
 * is what makes "no agreement, no account of that type" a property of the commit rather than of the
 * form. Idempotent: a document the subject already accepted at the current version is reported as
 * `alreadyRecorded` and nothing is written or changed for it, so a repeat submit cannot edit,
 * re-label or replace a record. The writer only ever issues inserts.
 */
export async function recordLegalAcceptances(
  transaction: Prisma.TransactionClient,
  input: LegalAcceptanceInput,
): Promise<LegalAcceptanceOutcome[]> {
  const required = documentsRequiredFor(input.roleAtAcceptance);
  const requested = input.documentCodes
    ? required.filter((document) => input.documentCodes!.includes(document.code))
    : required;

  // The publication gate runs before the first query, so an unpublished pack neither writes nor reads
  // the evidence table. Until the storage change is applied, every flow therefore behaves exactly as it
  // did before this module existed, which is what lets the code ship inert (§8.3).
  if (!requested.some((document) => document.status === "PUBLISHED")) {
    return requested.map((document) => ({
      documentCode: document.code,
      status: "skipped" as const,
      reason: "not_published" as const,
    }));
  }

  // Read the subject's own rows through the same transaction, so a re-submit of something already
  // held is recognised before an insert can collide with it.
  const existing = await transaction.legalAcceptance.findMany({
    where: {
      subjectReference: input.subjectReference,
      roleAtAcceptance: input.roleAtAcceptance,
      documentCode: { in: requested.map((document) => document.code as LegalDocumentCode) },
    },
    select: { documentCode: true, documentVersion: true },
  });
  const held = new Set(existing.map((row) => `${row.documentCode}@${row.documentVersion}`));

  const acceptedAt = input.acceptedAt;
  const outcomes: LegalAcceptanceOutcome[] = [];

  for (const document of requested) {
    if (document.status !== "PUBLISHED") {
      outcomes.push({ documentCode: document.code, status: "skipped", reason: "not_published" });
      continue;
    }

    if (held.has(`${document.code}@${document.version}`)) {
      outcomes.push({ documentCode: document.code, status: "alreadyRecorded" });
      continue;
    }

    try {
      const row = await transaction.legalAcceptance.create({
        data: {
          subjectReference: input.subjectReference,
          roleAtAcceptance: input.roleAtAcceptance,
          documentCode: document.code as LegalDocumentCode,
          documentVersion: document.version,
          documentFingerprint: document.fingerprint,
          locale: input.locale,
          source: input.source,
          acceptedAt,
        },
      });

      // One audit event per acceptance, on the same client, so the evidence table is never the only
      // copy of the fact and an audit failure takes the acceptance down with it.
      await recordAuditEvent(transaction, {
        actorId: input.subjectReference,
        action: "LEGAL_DOCUMENT_ACCEPTED",
        targetType: "legal_acceptance",
        targetId: row.id,
        metadata: {
          code: document.code,
          version: document.version,
          locale: input.locale,
          source: input.source,
          fingerprint: document.fingerprint,
        },
      });

      held.add(`${document.code}@${document.version}`);
      outcomes.push({ documentCode: document.code, status: "recorded" });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        // The same act arriving twice through two connections. Nothing may be quietly skipped: the
        // caller re-runs the whole transaction, and the read above recognises the committed row.
        throw new LegalAcceptanceConflictError("duplicate", document.code, error);
      }

      const message = error instanceof Error ? error.message : String(error);

      if (message.includes("legal_acceptances_unknown_subject")) {
        throw new LegalAcceptanceConflictError("unknown_subject", document.code, error);
      }

      if (message.includes("legal_acceptances_immutable")) {
        logger.error("legal.acceptance.immutable_write_attempt", {
          documentCode: document.code,
          message,
        });
        throw new LegalAcceptanceImmutableError(document.code, error);
      }

      if (isSerializationFailure(error, message)) {
        throw new LegalAcceptanceConflictError("serialization", document.code, error);
      }

      throw error;
    }
  }

  return outcomes;
}

/**
 * The registration and onboarding shape of the same write, called inside the transaction that already
 * creates the account or changes the role, so "no agreement, no account of that type" is enforced by
 * the commit rather than by the form (§10).
 *
 * The caller contributes the affirmation and nothing else: the capacity comes from the flow plus the
 * actor's own vendor and courier rows, and the codes, versions, fingerprints, source and timestamp are
 * resolved server-side here and in `recordLegalAcceptances`. A submission without the affirmation is
 * not a refusal of the documents and is never recorded as one — the owner has reserved decline handling
 * per flow (§14 R10) — so it returns an empty set and leaves the surrounding mutation untouched. While
 * every document is `DRAFT_UNPUBLISHED` nothing is written at all, which is what keeps the feature
 * inert until publication (§8.3).
 */
export async function recordRegistrationAcceptance(
  transaction: Prisma.TransactionClient,
  input: {
    subjectReference: string;
    flow: LegalAcceptanceSource;
    locale: string;
    acceptedAt: Date;
    links?: LegalCapacityLinks;
    affirmed: boolean;
    documentCodes?: readonly string[];
  },
): Promise<LegalAcceptanceOutcome[]> {
  if (!input.affirmed) {
    return [];
  }

  const role = legalActorRoleFor({ flow: input.flow, links: input.links ?? {} });
  const required = documentsRequiredFor(role);

  if (!required.some((document) => document.status === "PUBLISHED")) {
    return required.map((document) => ({
      documentCode: document.code,
      status: "skipped" as const,
      reason: "not_published" as const,
    }));
  }

  return recordLegalAcceptances(transaction, {
    subjectReference: input.subjectReference,
    roleAtAcceptance: role,
    source: input.flow,
    locale: input.locale,
    acceptedAt: input.acceptedAt,
    documentCodes: input.documentCodes,
  });
}

/**
 * Runs a transaction that writes acceptance evidence, re-running the whole thing when the guardrail
 * lock collides with a concurrent deletion or a double submit (§8.4). The retry is bounded, and it is
 * the transaction that repeats — never the failing insert alone, because after a conflict the prior
 * snapshot is void. A subject that cannot be found is not retried here: the account is gone or being
 * deleted, so the caller reports the conflict instead of looping.
 */
export const LEGAL_ACCEPTANCE_MAX_ATTEMPTS = 3;

export async function runLegalAcceptanceTransaction<T>(
  operation: () => Promise<T>,
  attempts = LEGAL_ACCEPTANCE_MAX_ATTEMPTS,
): Promise<T> {
  let lastError: unknown;

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (!(error instanceof LegalAcceptanceConflictError) || error.reason === "unknown_subject") {
        throw error;
      }

      lastError = error;
      // A short, fixed backoff: the collision window is a locking read against one row, not a queue.
      await new Promise((resolve) => setTimeout(resolve, 25 * (attempt + 1)));
    }
  }

  logger.warn("legal.acceptance.conflict_unresolved", {
    reason: lastError instanceof LegalAcceptanceConflictError ? lastError.reason : "unknown",
    attempts,
  });

  throw lastError;
}

/**
 * A refusal, recorded as an audit event only. `a row exists ⟺ they agreed` is the sentence the whole
 * design keeps true, so declining never writes evidence and never borrows a consent category: no
 * marketing preference is read or implied anywhere in this module (§8.6).
 */
export async function recordLegalAcceptanceDecline(
  transaction: Prisma.TransactionClient,
  input: {
    subjectReference: string;
    documentCodes: readonly string[];
    source: LegalAcceptanceSource;
  },
): Promise<void> {
  await recordAuditEvent(transaction, {
    actorId: input.subjectReference,
    action: "LEGAL_DOCUMENT_ACCEPTANCE_DECLINED",
    targetType: "legal_acceptance",
    // No row to point at: the absence of one is what the refusal means.
    targetId: null,
    metadata: { codes: [...input.documentCodes], source: input.source },
  });
}

/**
 * The refusal of a person who already holds an account, committed on its own so the audit line survives
 * the submission that stopped (§10 row 8). A refusal at registration cannot be recorded this way:
 * `audit_logs.actor_id` is a foreign key to `users`, and a declined sign-up has no user row to name, so
 * the form error is the whole record of it.
 */
export async function recordAcceptanceDecline(input: {
  subjectReference: string;
  documentCodes: readonly string[];
  source: LegalAcceptanceSource;
}): Promise<void> {
  try {
    await getDatabase().$transaction((transaction) =>
      recordLegalAcceptanceDecline(transaction, input),
    );
  } catch {
    // A person who said no is not served a failure they cannot get past: the refusal stays visible in
    // the form, and the missing audit line is the operator's problem to see.
    logger.warn("legal.acceptance.decline_unrecorded", { source: input.source });
  }
}

/** Reads a subject's evidence without touching `users`: a record outlives the account it names (§6.3). */
export async function findLegalAcceptances(
  subjectReference: string,
): Promise<SubjectLegalAcceptances> {
  const rows = await getDatabase().legalAcceptance.findMany({
    where: { subjectReference },
    orderBy: { acceptedAt: "asc" },
  });

  const grouped: SubjectLegalAcceptances = {
    BUYER: [],
    SELLER: [],
    SELLER_MANAGED_AGENT: [],
    INDEPENDENT_AGENT: [],
  };

  for (const row of rows) {
    grouped[row.roleAtAcceptance].push({
      roleAtAcceptance: row.roleAtAcceptance,
      documentCode: row.documentCode,
      documentVersion: row.documentVersion,
      documentFingerprint: row.documentFingerprint,
      locale: row.locale,
      source: row.source,
      acceptedAt: row.acceptedAt,
    });
  }

  return grouped;
}

/** True only when this subject, in this capacity, holds the currently published version on record. */
export function hasAcceptedCurrentVersion(
  acceptances: SubjectLegalAcceptances,
  role: LegalActorRole,
  code: string,
): boolean {
  const document = documentsRequiredFor(role).find((entry) => entry.code === code);

  if (!document) {
    return false;
  }

  return acceptances[role].some(
    (acceptance) =>
      acceptance.documentCode === code && acceptance.documentVersion === document.version,
  );
}

/**
 * The read behind every acceptance surface and gate: what this actor still has to accept. The
 * capacity is resolved from their own account role and their own vendor and courier rows, never from
 * the request. A document republished at a newer version appears here again while the record of the
 * version already agreed to stays untouched, because nothing in this module updates or deletes one.
 */
export async function outstandingLegalAcceptances(
  actor: Actor,
  client?: Prisma.TransactionClient,
): Promise<RequiredLegalDocument[]> {
  const { role } = await resolveLegalActorRole(client ?? getDatabase(), actor);

  return outstandingForCapacity(actor.id, role);
}

/** The same set for one capacity already resolved and confirmed by the caller. */
export async function outstandingForCapacity(
  subjectReference: string,
  role: LegalActorRole,
): Promise<RequiredLegalDocument[]> {
  const acceptances = await findLegalAcceptances(subjectReference);
  const recorded = new Set(
    acceptances[role].map(
      (acceptance) => `${acceptance.documentCode}@${acceptance.documentVersion}`,
    ),
  );

  return documentsRequiredFor(role).filter(
    (document) =>
      document.status === "PUBLISHED" && !recorded.has(`${document.code}@${document.version}`),
  );
}

export function isUniqueConstraintError(
  error: unknown,
): error is Prisma.PrismaClientKnownRequestError {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

/** 40001 is the SQLSTATE, 40P01 a deadlock, P2034 how Prisma reports both (§8.4). */
function isSerializationFailure(error: unknown, message: string): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
    return true;
  }

  return (
    message.includes("40001") ||
    message.includes("40P01") ||
    message.includes("could not serialize access due to concurrent update") ||
    message.includes("deadlock detected")
  );
}
