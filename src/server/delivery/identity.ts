import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import {
  IDENTITY_REPLACEMENT_LIMIT,
  IDENTITY_SLOTS,
  LEGACY_IDENTITY_TYPE,
} from "@/features/delivery/identity-rules";
import type { DeliveryDocumentType } from "@/generated/prisma/enums";
import { logger } from "@/lib/logging/logger";
import { auditDelivery } from "@/server/delivery/audit";
import {
  deletePreparedCourierDocument,
  prepareCourierDocument,
  storePreparedCourierDocument,
  type PreparedCourierDocument,
} from "@/server/delivery/documents";
import { getDatabase } from "@/server/db/client";

export interface IdentityUploadFile {
  type: DeliveryDocumentType;
  filename: string;
  contentType: string;
  bytes: Uint8Array;
}

export type IdentitySubmissionResult =
  { ok: true; documentIds: string[] } | { ok: false; error: string; missing?: string[] };

/** Where the courier stands against the replacement limit. */
export interface IdentityCycle {
  limit: number;
  /** Replacement submissions already used in the current cycle. */
  used: number;
  remaining: number;
  /** True when the next submission is the application's first capture set. */
  initialPending: boolean;
}

type CycleClient = Pick<Prisma.TransactionClient, "courierDocument" | "auditLog">;

const SLOT_TYPES: DeliveryDocumentType[] = IDENTITY_SLOTS.map((slot) => slot.type);
const IDENTITY_TYPES: DeliveryDocumentType[] = [
  ...IDENTITY_SLOTS.map((slot) => slot.type),
  LEGACY_IDENTITY_TYPE,
];

/** Per slot: a card side may be a scanned PDF, a live selfie cannot. */
const SLOT_CONTENT_TYPES: Record<string, readonly string[]> = {
  NATIONAL_ID_FRONT: ["image/jpeg", "image/png", "image/webp", "application/pdf"],
  NATIONAL_ID_BACK: ["image/jpeg", "image/png", "image/webp", "application/pdf"],
  SELFIE: ["image/jpeg", "image/png", "image/webp"],
};

/**
 * A verification cycle starts at the most recent administrator decision on any
 * identity capture of the application, and allows two replacement submissions.
 * Until the first decision, the earliest submission is the registration set and
 * is not counted. Only an administrator's decision starts a new cycle: nothing
 * here resets on time, on a page load or on anything the courier does.
 */
async function readIdentityCycle(db: CycleClient, applicationId: string): Promise<IdentityCycle> {
  const identityDocuments = await db.courierDocument.findMany({
    where: { courierApplicationId: applicationId, deletedAt: null, type: { in: IDENTITY_TYPES } },
    select: { reviewedAt: true },
  });
  const decisionAt = identityDocuments.reduce<Date | null>((latest, document) => {
    if (!document.reviewedAt) return latest;
    return !latest || document.reviewedAt > latest ? document.reviewedAt : latest;
  }, null);

  const submissions = await db.auditLog.count({
    where: {
      action: "COURIER_DOCUMENT_UPLOADED",
      targetType: "courier_application",
      targetId: applicationId,
      metadata: { path: ["source"], equals: "identity_verification" },
      ...(decisionAt ? { createdAt: { gt: decisionAt } } : {}),
    },
  });

  const used = decisionAt ? submissions : Math.max(0, submissions - 1);
  return {
    limit: IDENTITY_REPLACEMENT_LIMIT,
    used,
    remaining: Math.max(0, IDENTITY_REPLACEMENT_LIMIT - used),
    initialPending: !decisionAt && submissions === 0,
  };
}

export async function getIdentityCycleForCourier(courierId: string): Promise<IdentityCycle | null> {
  const application = await getDatabase().courierApplication.findFirst({
    where: { courierId },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  if (!application) return null;
  return readIdentityCycle(getDatabase(), application.id);
}

/**
 * The same three files sent twice add nothing for a reviewer. Only an exact
 * repeat of a whole set is a duplicate: re-sending an approved card side with
 * a retaken selfie is a legitimate replacement.
 */
async function isDuplicateCaptureSet(
  db: CycleClient,
  applicationId: string,
  files: readonly PreparedCourierDocument[],
): Promise<boolean> {
  const documents = await db.courierDocument.findMany({
    where: { courierApplicationId: applicationId, deletedAt: null, type: { in: SLOT_TYPES } },
    select: { id: true, type: true, contentHash: true },
  });
  const captureOf = new Map(documents.map((document) => [document.id, captureKey(document)]));
  const submissions = await db.auditLog.findMany({
    where: {
      action: "COURIER_DOCUMENT_UPLOADED",
      targetType: "courier_application",
      targetId: applicationId,
      metadata: { path: ["source"], equals: "identity_verification" },
    },
    select: { metadata: true },
  });

  const candidate = files
    .map((file) => captureKey(file))
    .sort()
    .join("|");
  return submissions.some((submission) => {
    const captures = uploadedDocumentIds(submission.metadata)
      .map((id) => captureOf.get(id))
      .filter((capture): capture is string => Boolean(capture));
    return captures.length === files.length && [...captures].sort().join("|") === candidate;
  });
}

function captureKey(document: { type: string; contentHash: string }): string {
  return `${document.type}:${document.contentHash}`;
}

/** Audit metadata is untrusted JSON; only the document id list is read. */
function uploadedDocumentIds(metadata: Prisma.JsonValue): string[] {
  if (typeof metadata !== "object" || metadata === null || Array.isArray(metadata)) return [];
  const ids = (metadata as Record<string, Prisma.JsonValue>).documentIds;
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
}

/**
 * Records the three manual identity captures for one courier application.
 *
 * Every file is validated before any byte reaches storage, and the database
 * write is transactional, so a rejected upload cannot leave a half-finished
 * application. The owning application is re-read from the database here; the
 * caller never gets to assert which application a document belongs to.
 *
 * The replacement limit is read once before storing and again inside the
 * transaction while the application row is locked, so two requests racing each
 * other cannot both take the last submission.
 */
export async function submitIdentityVerification(input: {
  courierId: string;
  applicationId: string;
  actorId: string;
  files: readonly IdentityUploadFile[];
  maxBytes?: number;
}): Promise<IdentitySubmissionResult> {
  const db = getDatabase();

  const application = await db.courierApplication.findFirst({
    where: { id: input.applicationId, courierId: input.courierId },
    select: { id: true },
  });
  if (!application) return { ok: false, error: "forbidden" };

  const missing = IDENTITY_SLOTS.filter(
    (slot) => !input.files.some((file) => file.type === slot.type),
  ).map((slot) => slot.type);
  if (missing.length > 0) return { ok: false, error: "identity_slots_required", missing };

  const prepared: PreparedCourierDocument[] = [];
  for (const file of input.files) {
    if (!(SLOT_TYPES as readonly string[]).includes(file.type))
      return { ok: false, error: "identity_slots_required", missing: [] };
    if (!SLOT_CONTENT_TYPES[file.type]?.includes(file.contentType)) {
      return { ok: false, error: "invalid_content_type", missing: [] };
    }

    const result = prepareCourierDocument({
      ownerSegment: application.id,
      type: file.type,
      filename: file.filename,
      bytes: file.bytes,
      contentType: file.contentType,
      maxBytes: input.maxBytes,
    });
    if (!result.ok) return { ok: false, error: result.error, missing: [] };
    prepared.push(result.document);
  }

  if ((await readIdentityCycle(db, application.id)).remaining === 0) {
    return { ok: false, error: "identity_limit_reached" };
  }
  if (await isDuplicateCaptureSet(db, application.id, prepared)) {
    return { ok: false, error: "duplicate_submission" };
  }

  const stored: PreparedCourierDocument[] = [];
  try {
    for (const document of prepared) {
      await storePreparedCourierDocument(document);
      stored.push(document);
    }

    const recorded = await db.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "courier_applications" WHERE "id" = ${application.id}::uuid FOR UPDATE
      `;
      if ((await readIdentityCycle(tx, application.id)).remaining === 0) {
        return { ok: false as const, error: "identity_limit_reached" };
      }
      if (await isDuplicateCaptureSet(tx, application.id, prepared)) {
        return { ok: false as const, error: "duplicate_submission" };
      }

      const rows: { id: string; type: DeliveryDocumentType }[] = [];
      for (const document of prepared) {
        const row = await tx.courierDocument.create({
          data: {
            courierApplicationId: application.id,
            type: document.type,
            storageKey: document.storageKey,
            contentType: document.contentType,
            byteSize: document.byteSize,
            contentHash: document.contentHash,
            status: "PENDING",
          },
          select: { id: true, type: true },
        });
        rows.push(row);
      }

      await auditDelivery(tx, {
        actorId: input.actorId,
        action: "COURIER_DOCUMENT_UPLOADED",
        targetType: "courier_application",
        targetId: application.id,
        metadata: {
          source: "identity_verification",
          applicationId: application.id,
          documentIds: rows.map((row) => row.id),
          types: rows.map((row) => row.type),
        },
      });

      return { ok: true as const, rows };
    });

    if (!recorded.ok) {
      for (const document of stored) await deletePreparedCourierDocument(document);
      return recorded;
    }

    logger.info("delivery.identity.submitted", {
      applicationId: application.id,
      documentCount: recorded.rows.length,
    });

    return { ok: true, documentIds: recorded.rows.map((row) => row.id) };
  } catch (error) {
    // Never leave a private object that no database row points at.
    for (const document of stored) await deletePreparedCourierDocument(document);
    throw error;
  }
}
