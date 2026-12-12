import {
  isAuthorizationRequired,
  isLicenceRequired,
  REGISTRATION_REQUIRED_VEHICLES,
} from "@/features/delivery/verification-rules";
import type { IdentityDocumentLike } from "@/features/delivery/identity-rules";

import type {
  DeliveryDocumentStatus,
  DeliveryDocumentType,
  VehicleOwnerType,
  VehicleType,
} from "@/generated/prisma/enums";

/**
 * The single rule set for which documents must be approved before an
 * administrator may approve a courier. Kept framework free, like
 * `document-rules.ts`, so the server-side gate and the Admin checklist can
 * never drift apart.
 *
 * Approval is a manual decision: an administrator compares the two card sides
 * with the live selfie. Nothing here scores, matches or automates that
 * comparison.
 */

export type DocumentOutcome =
  "SATISFIED" | "MISSING" | "PENDING" | "REJECTED" | "RESUBMISSION_REQUIRED" | "EXPIRED";

export interface DocumentCheck {
  type: DeliveryDocumentType;
  mandatory: boolean;
  outcome: DocumentOutcome;
  /** The status actually on file, or null when nothing of that type exists. */
  status: DeliveryDocumentStatus | null;
}

export interface ApprovalReadiness {
  checks: DocumentCheck[];
  /** Identity is mandatory for every courier, so this check always exists. */
  nationalId: DocumentCheck;
  /** The live selfie an administrator compares against the card. Always gates. */
  selfie: DocumentCheck;
  /** Only demanded when the vehicle is owned by somebody else. */
  vehicleAuthorization: DocumentCheck;
  blocking: DocumentCheck[];
  ready: boolean;
}

function outcomeFor(status: DeliveryDocumentStatus): DocumentOutcome {
  switch (status) {
    case "APPROVED":
      return "SATISFIED";
    case "PENDING":
      return "PENDING";
    case "REJECTED":
      return "REJECTED";
    case "RESUBMISSION_REQUIRED":
      return "RESUBMISSION_REQUIRED";
    case "EXPIRED":
      return "EXPIRED";
  }
}

const timestamp = (document: IdentityDocumentLike): number => document.createdAt?.getTime() ?? 0;

/**
 * A resubmission leaves the replaced file on the row it was decided against, so
 * only the newest copy of each type describes what an administrator is looking
 * at. Judging anything older would let a rejection outlive the capture that
 * answered it, and would block an approval the reviewer has already cleared.
 */
function latestByType(
  documents: readonly IdentityDocumentLike[],
): Map<DeliveryDocumentType, IdentityDocumentLike> {
  const newest = new Map<DeliveryDocumentType, IdentityDocumentLike>();

  for (const document of documents) {
    const previous = newest.get(document.type);
    if (!previous || timestamp(document) >= timestamp(previous)) {
      newest.set(document.type, document);
    }
  }

  return newest;
}

function checkDocument(
  type: DeliveryDocumentType,
  mandatory: boolean,
  document: IdentityDocumentLike | undefined,
): DocumentCheck {
  if (!document) return { type, mandatory, outcome: "MISSING", status: null };
  return { type, mandatory, outcome: outcomeFor(document.status), status: document.status };
}

/**
 * Ordered most blocking first so the administrator is told what actually stops
 * an approval rather than a detail that is merely awaiting review.
 */
const BLOCKING_SEVERITY: readonly DocumentOutcome[] = [
  "MISSING",
  "REJECTED",
  "EXPIRED",
  "RESUBMISSION_REQUIRED",
  "PENDING",
];

/** SATISFIED is absent from the list on purpose: a satisfied side never blocks. */
function blockingIndex(outcome: DocumentOutcome): number {
  const index = BLOCKING_SEVERITY.indexOf(outcome);
  return index === -1 ? Number.MAX_SAFE_INTEGER : index;
}

function moreBlocking(left: DocumentCheck, right: DocumentCheck): DocumentCheck {
  return blockingIndex(left.outcome) <= blockingIndex(right.outcome) ? left : right;
}

/**
 * The National ID requirement, reported under whichever slot is the blocker.
 * A courier who supplied both sides must have both approved; a courier on the
 * older single-image flow keeps that image as proof of the card, because
 * retiring it would invalidate a verification that was already granted.
 */
function identityCheck(
  documents: readonly IdentityDocumentLike[],
  latest: Map<DeliveryDocumentType, IdentityDocumentLike>,
): DocumentCheck {
  const legacy = latest.get("NATIONAL_ID");
  if (legacy?.status === "APPROVED") {
    return { type: "NATIONAL_ID", mandatory: true, outcome: "SATISFIED", status: "APPROVED" };
  }

  // Card slots only: a legacy courier who adds a selfie is still judged on the
  // single image they were verified against.
  const usesSlots = documents.some(
    (document) => document.type === "NATIONAL_ID_FRONT" || document.type === "NATIONAL_ID_BACK",
  );
  if (!usesSlots) return checkDocument("NATIONAL_ID", true, legacy);

  const front = checkDocument("NATIONAL_ID_FRONT", true, latest.get("NATIONAL_ID_FRONT"));
  const back = checkDocument("NATIONAL_ID_BACK", true, latest.get("NATIONAL_ID_BACK"));

  // Both sides cleared is one satisfied requirement; anything less is reported
  // under the side that actually stops the approval.
  if (front.outcome === "SATISFIED" && back.outcome === "SATISFIED") {
    return { type: "NATIONAL_ID", mandatory: true, outcome: "SATISFIED", status: "APPROVED" };
  }

  return moreBlocking(front, back);
}

export function evaluateCourierApprovalDocuments(input: {
  documents: readonly IdentityDocumentLike[];
  vehicleType?: VehicleType | null;
  ownerType?: VehicleOwnerType | null;
}): ApprovalReadiness {
  const latest = latestByType(input.documents);
  const vehicleType = input.vehicleType ?? null;
  const ownerType = input.ownerType ?? null;

  const nationalId = identityCheck(input.documents, latest);
  const selfie = checkDocument("SELFIE", true, latest.get("SELFIE"));
  const drivingLicence = checkDocument(
    "DRIVING_LICENCE",
    isLicenceRequired(vehicleType),
    latest.get("DRIVING_LICENCE"),
  );
  const vehicleRegistration = checkDocument(
    "VEHICLE_REGISTRATION",
    vehicleType !== null && REGISTRATION_REQUIRED_VEHICLES.includes(vehicleType),
    latest.get("VEHICLE_REGISTRATION"),
  );
  const vehicleAuthorization = checkDocument(
    "VEHICLE_AUTHORIZATION",
    isAuthorizationRequired(ownerType),
    latest.get("VEHICLE_AUTHORIZATION"),
  );

  const checks = [nationalId, selfie, drivingLicence, vehicleRegistration, vehicleAuthorization];
  const blocking = checks.filter((check) => check.mandatory && check.outcome !== "SATISFIED");

  return {
    checks,
    nationalId,
    selfie,
    vehicleAuthorization,
    blocking,
    ready: blocking.length === 0,
  };
}
