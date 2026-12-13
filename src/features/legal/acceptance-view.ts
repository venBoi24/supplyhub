import "server-only";

import { fingerprintLabel } from "@/content/legal/registry";
import { readLegalAcceptanceTicks, type LegalAcceptanceControl } from "@/features/legal/ticks";
import type { LegalAcceptanceSource, LegalActorRole } from "@/generated/prisma/enums";
import type { Actor } from "@/server/auth/actor";
import { getDatabase } from "@/server/db/client";
import { findLegalAcceptances } from "@/server/legal/acceptance";
import {
  legalCapacityForFlow,
  resolveLegalActorRole,
  UnsupportedCapacityError,
  type LegalCapacityLinks,
} from "@/server/legal/actor-role";
import { documentsRequiredFor, type RequiredLegalDocument } from "@/server/legal/requirements";

/**
 * What an acceptance surface is allowed to show, computed on the server.
 *
 * A form never decides which documents it asks about: it names a flow, and the flow plus the rows the
 * person actually owns decide the capacity — the same way the writer will decide it when the submission
 * arrives. Because only `PUBLISHED` documents reach `controls`, every flow renders its draft state while
 * the pack is unpublished and records nothing, which is what lets the feature ship inert (§8.3).
 */

/** What the acceptance surface for one capacity may show. */
export interface LegalAcceptanceView {
  /** False when no drafted document binds this capacity, so the caller renders no acceptance UI. */
  supported: boolean;
  role: LegalActorRole | null;
  /** Published documents this person has not yet accepted: exactly the boxes to tick. */
  controls: LegalAcceptanceControl[];
  /** Published documents that bind the capacity at all, so "none published" reads apart from "all done". */
  publishedCount: number;
  /** Drafted documents that bind the capacity, published or not. */
  requiredCount: number;
}

const NO_CAPACITY: LegalAcceptanceView = {
  supported: false,
  role: null,
  controls: [],
  publishedCount: 0,
  requiredCount: 0,
};

function draftOnly(
  role: LegalActorRole,
  documents: readonly RequiredLegalDocument[],
): LegalAcceptanceView {
  return {
    supported: documents.length > 0,
    role,
    publishedCount: 0,
    requiredCount: documents.length,
    controls: [],
  };
}

async function view(role: LegalActorRole, subjectReference?: string): Promise<LegalAcceptanceView> {
  const documents = documentsRequiredFor(role);
  const published = documents.filter((document) => document.status === "PUBLISHED");

  // Nothing published means nothing to offer, and it also means the evidence table is never queried:
  // while the pack is unpublished, the acceptance surface is built entirely from the registry.
  if (published.length === 0) {
    return draftOnly(role, documents);
  }

  const accepted = subjectReference
    ? await acceptedKeys(subjectReference, role)
    : new Set<string>();

  return {
    supported: true,
    role,
    publishedCount: published.length,
    requiredCount: documents.length,
    controls: published
      .filter((document) => !accepted.has(`${document.code}@${document.version}`))
      .map((document) => ({
        code: document.code,
        labelKey: document.labelKey,
        title: document.title,
        version: document.version,
        slug: document.slug,
        fingerprintLabel: fingerprintLabel(document.fingerprint),
      })),
  };
}

async function acceptedKeys(subjectReference: string, role: LegalActorRole): Promise<Set<string>> {
  const grouped = await findLegalAcceptances(subjectReference);

  // Keyed by code and version together: a new published version of a document already accepted at an
  // older one is a new act, so it has to reappear as a control rather than read as already done.
  return new Set(grouped[role].map((record) => `${record.documentCode}@${record.documentVersion}`));
}

/**
 * The view for a signed-in person, in the capacity their own account actually holds. An account type no
 * drafted document binds — an administrator, a delivery company — gets `supported: false` rather than a
 * control it has no business seeing.
 */
export async function legalAcceptanceView(
  actor: Pick<Actor, "id" | "role">,
): Promise<LegalAcceptanceView> {
  let role: LegalActorRole;

  try {
    ({ role } = await resolveLegalActorRole(getDatabase(), actor));
  } catch (error) {
    if (error instanceof UnsupportedCapacityError) {
      return NO_CAPACITY;
    }

    throw error;
  }

  return view(role, actor.id);
}

/**
 * The view for one of the four journeys in the acceptance map. `subjectReference` is the id of an
 * existing account when the flow has one (verification, courier application); a sign-up has none yet, so
 * nothing can already be on record.
 */
export async function legalAcceptanceViewForFlow(
  flow: LegalAcceptanceSource,
  links: LegalCapacityLinks = {},
  subjectReference?: string,
): Promise<LegalAcceptanceView> {
  let role: LegalActorRole;

  try {
    role = legalCapacityForFlow(flow, links);
  } catch (error) {
    if (error instanceof UnsupportedCapacityError) {
      return NO_CAPACITY;
    }

    throw error;
  }

  return view(role, subjectReference);
}

/**
 * The courier capacity is a fact about the applicant's own profile — whether a seller employs them
 * decides which of the two delivery documents binds them — so it is read here rather than passed in by
 * a page. A profile that does not exist yet is an independent applicant, which is what a self-signup
 * creates.
 */
export async function courierAcceptanceView(actorId: string): Promise<LegalAcceptanceView> {
  const profile = await getDatabase().courierProfile.findUnique({
    where: { userId: actorId },
    select: { vendorId: true },
  });

  return legalAcceptanceViewForFlow(
    "COURIER_APPLICATION",
    { courierVendorId: profile?.vendorId ?? null },
    actorId,
  );
}

/**
 * The affirmation a registration or onboarding flow may act on: every published document this capacity
 * has to accept, ticked. A partial set is a refusal, not a smaller agreement, and records nothing.
 */
export function isAffirming(acceptance: LegalAcceptanceView, formData: FormData): boolean {
  if (acceptance.controls.length === 0) {
    return false;
  }

  const ticks = readLegalAcceptanceTicks(formData);

  return acceptance.controls.every((control) => ticks.has(control.code));
}
