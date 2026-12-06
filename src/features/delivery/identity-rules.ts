import type { DeliveryDocumentStatus, DeliveryDocumentType } from "@/generated/prisma/enums";

/**
 * Manual identity verification slots for couriers. Kept framework free, like
 * `document-rules.ts`, so the courier form, the server action, the Admin review
 * layout and the approval gate all describe the same three captures.
 *
 * No face matching or biometric comparison happens anywhere: an administrator
 * looks at these images and decides.
 */

export type IdentitySlotType = "NATIONAL_ID_FRONT" | "NATIONAL_ID_BACK" | "SELFIE";

export interface IdentitySlot {
  type: IdentitySlotType;
  labelKey: string;
  /** Short instruction shown to the courier for this capture. */
  hintKey: string;
  /** Every slot is mandatory before the verification may be submitted. */
  required: true;
}

export const IDENTITY_SLOTS: readonly IdentitySlot[] = [
  {
    type: "NATIONAL_ID_FRONT",
    labelKey: "delivery.identity.slots.NATIONAL_ID_FRONT",
    hintKey: "delivery.identity.hints.NATIONAL_ID_FRONT",
    required: true,
  },
  {
    type: "NATIONAL_ID_BACK",
    labelKey: "delivery.identity.slots.NATIONAL_ID_BACK",
    hintKey: "delivery.identity.hints.NATIONAL_ID_BACK",
    required: true,
  },
  {
    type: "SELFIE",
    labelKey: "delivery.identity.slots.SELFIE",
    hintKey: "delivery.identity.hints.SELFIE",
    required: true,
  },
] as const;

/** Form field names for the three captures, in the order the courier meets them. */
export const IDENTITY_UPLOAD_FIELDS: readonly { field: string; type: IdentitySlotType }[] = [
  { field: "front", type: "NATIONAL_ID_FRONT" },
  { field: "back", type: "NATIONAL_ID_BACK" },
  { field: "selfie", type: "SELFIE" },
];

/**
 * Couriers verified before slots existed hold one flat image. That single
 * capture remains valid proof so no historical record is invalidated.
 */
export const LEGACY_IDENTITY_TYPE: DeliveryDocumentType = "NATIONAL_ID";

export interface IdentityDocumentLike {
  type: DeliveryDocumentType;
  status: DeliveryDocumentStatus;
  /** Present on stored rows; lets a later capture supersede an older decision. */
  createdAt?: Date;
}

/** Presence checks need the type only, so callers with partial rows can reuse them. */
export interface IdentityTypeLike {
  type: DeliveryDocumentType;
}

export interface IdentitySlotState {
  slot: IdentitySlot;
  /** Live document rows for this slot, newest decision first. */
  statuses: DeliveryDocumentStatus[];
  captured: boolean;
  approved: boolean;
  /** The status an administrator should see, or null when nothing is on file. */
  status: DeliveryDocumentStatus | null;
}

export interface IdentitySubmission {
  slots: IdentitySlotState[];
  missing: IdentitySlotType[];
  /** True when every mandatory slot has at least one live document row. */
  complete: boolean;
  /** True when the two ID sides alone already prove identity the legacy way. */
  legacyIdentityPresent: boolean;
}

const STATUS_ACTIONABILITY: readonly DeliveryDocumentStatus[] = [
  "APPROVED",
  "PENDING",
  "RESUBMISSION_REQUIRED",
  "EXPIRED",
  "REJECTED",
];

function rankStatuses(statuses: readonly DeliveryDocumentStatus[]): DeliveryDocumentStatus | null {
  if (statuses.length === 0) return null;
  const sorted = [...statuses].sort(
    (a, b) => STATUS_ACTIONABILITY.indexOf(a) - STATUS_ACTIONABILITY.indexOf(b),
  );
  return sorted[0] ?? null;
}

function statusesFor(
  documents: readonly IdentityDocumentLike[],
  type: DeliveryDocumentType,
): DeliveryDocumentStatus[] {
  return documents.filter((document) => document.type === type).map((document) => document.status);
}

export function hasApprovedDocument(
  documents: readonly IdentityDocumentLike[],
  type: DeliveryDocumentType,
): boolean {
  return documents.some((document) => document.type === type && document.status === "APPROVED");
}

export function hasAnyDocument(
  documents: readonly IdentityTypeLike[],
  type: DeliveryDocumentType,
): boolean {
  return documents.some((document) => document.type === type);
}

export function evaluateIdentitySubmission(
  documents: readonly IdentityDocumentLike[],
): IdentitySubmission {
  const slots = IDENTITY_SLOTS.map((slot) => {
    const statuses = statusesFor(documents, slot.type);
    const status = rankStatuses(statuses);
    return {
      slot,
      statuses,
      captured: statuses.length > 0,
      approved: statuses.includes("APPROVED"),
      status,
    };
  });

  const missing = slots.filter((entry) => !entry.captured).map((entry) => entry.slot.type);

  return {
    slots,
    missing,
    complete: missing.length === 0,
    legacyIdentityPresent: hasAnyDocument(documents, LEGACY_IDENTITY_TYPE),
  };
}

/**
 * Identity is proven either by one approved flat National ID (every courier
 * verified to date) or by both sides of the card approved together. Requiring
 * both sides once a courier uses the new flow is stricter than the old single
 * image, never looser.
 */
export function identityProven(documents: readonly IdentityDocumentLike[]): boolean {
  if (hasApprovedDocument(documents, LEGACY_IDENTITY_TYPE)) return true;
  return (
    hasApprovedDocument(documents, "NATIONAL_ID_FRONT") &&
    hasApprovedDocument(documents, "NATIONAL_ID_BACK")
  );
}

export function isIdentitySlotType(type: DeliveryDocumentType): type is IdentitySlotType {
  return IDENTITY_SLOTS.some((slot) => slot.type === type);
}

/**
 * Replacement submissions a courier may send between two administrator
 * decisions on their identity captures. The first capture set of an
 * application is the registration submission and is not a replacement.
 */
export const IDENTITY_REPLACEMENT_LIMIT = 2;

/**
 * A capture is superseded once a newer capture of the same slot exists. Its
 * row and the decision recorded against it stay in history untouched. Works on
 * any input order.
 */
export function supersededIdentityDocumentIds(
  documents: readonly (IdentityDocumentLike & { id: string })[],
): Set<string> {
  const superseded = new Set<string>();
  const groups = new Map<DeliveryDocumentType, (IdentityDocumentLike & { id: string })[]>();

  for (const document of documents) {
    if (!isIdentitySlotType(document.type) && document.type !== LEGACY_IDENTITY_TYPE) continue;
    const group = groups.get(document.type);
    if (group) group.push(document);
    else groups.set(document.type, [document]);
  }

  for (const group of groups.values()) {
    const first = group[0];
    if (!first) continue;
    let newest = first;
    for (const document of group) {
      if (capturedAt(document) > capturedAt(newest)) newest = document;
    }
    for (const document of group) {
      if (document !== newest) superseded.add(document.id);
    }
  }

  return superseded;
}

const capturedAt = (document: IdentityDocumentLike): number => document.createdAt?.getTime() ?? 0;

/**
 * True when the capture currently on file in some slot still awaits a decision.
 * An older copy left pending by a resubmission is history and must not keep the
 * application in the review queue.
 */
export function hasPendingIdentityCapture(documents: readonly IdentityDocumentLike[]): boolean {
  return latestSlotDocuments(documents).some((document) => document.status === "PENDING");
}

export type IdentityReviewState = "not_started" | "pending_review" | "needs_attention" | "verified";

/**
 * Only the newest capture in each slot describes the submission on file. A
 * rejection of an older scan must not outlive the photograph that replaced it,
 * otherwise a courier could never leave "needs attention".
 */
function latestSlotDocuments(documents: readonly IdentityDocumentLike[]): IdentityDocumentLike[] {
  const newest = new Map<IdentitySlotType, IdentityDocumentLike>();
  for (const document of documents) {
    if (!isIdentitySlotType(document.type)) continue;
    const previous = newest.get(document.type);
    if (!previous || (document.createdAt?.getTime() ?? 0) >= (previous.createdAt?.getTime() ?? 0)) {
      newest.set(document.type, document);
    }
  }
  return [...newest.values()];
}

/**
 * Where the identity verification itself stands. This is deliberately separate
 * from the courier application status: an approved courier can still have a
 * capture awaiting review, and a pending application can hold approved captures.
 */
export function identityReviewState(
  documents: readonly IdentityDocumentLike[],
): IdentityReviewState {
  const slots = latestSlotDocuments(documents);
  if (slots.length === 0) return identityProven(documents) ? "verified" : "not_started";

  if (
    slots.some(
      (document) =>
        document.status === "REJECTED" ||
        document.status === "RESUBMISSION_REQUIRED" ||
        document.status === "EXPIRED",
    )
  ) {
    return "needs_attention";
  }

  if (slots.every((document) => document.status === "APPROVED")) return "verified";
  return "pending_review";
}

/**
 * True when the identity on file may not take on new deliveries: a capture
 * awaiting review, one an administrator rejected or asked to see again, or an
 * identity that was never proven at all.
 */
export function identityBlocksNewAssignments(documents: readonly IdentityDocumentLike[]): boolean {
  return identityReviewState(documents) !== "verified" || !identityProven(documents);
}
