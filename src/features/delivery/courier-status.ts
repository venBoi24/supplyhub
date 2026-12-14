import { hasAnyDocument, LEGACY_IDENTITY_TYPE } from "@/features/delivery/identity-rules";

import type {
  CourierAccountStatus,
  CourierApplicationStatus,
  DeliveryDocumentStatus,
  DeliveryDocumentType,
  VehicleType,
} from "@/generated/prisma/enums";

/**
 * A courier cannot receive offers until an administrator approves the account.
 * Keep this predicate in one place so the dashboard and tests cannot drift.
 */
export function canCourierAcceptOffers(status: CourierAccountStatus): boolean {
  return status === "APPROVED";
}

export type CourierApplicationStage =
  "deactivated" | "suspended" | "approved" | "rejected" | "resubmission" | "draft" | "pending";

export type CourierVerificationState =
  "not_submitted" | "missing_required" | "needs_attention" | "pending" | "verified";

export const COURIER_VERIFICATION_LABEL_KEYS: Record<CourierVerificationState, string> = {
  not_submitted: "delivery.courier.verification.not_submitted",
  missing_required: "delivery.courier.verification.missing_required",
  needs_attention: "delivery.courier.verification.needs_attention",
  pending: "delivery.courier.verification.pending",
  verified: "delivery.courier.verification.verified",
};

export function courierApplicationStage(
  accountStatus: CourierAccountStatus,
  applicationStatus: CourierApplicationStatus | null | undefined,
): CourierApplicationStage {
  if (accountStatus === "DEACTIVATED") return "deactivated";
  if (accountStatus === "SUSPENDED") return "suspended";
  if (accountStatus === "APPROVED" || applicationStatus === "APPROVED") return "approved";
  if (accountStatus === "REJECTED" || applicationStatus === "REJECTED") return "rejected";
  if (applicationStatus === "RESUBMISSION_REQUIRED") return "resubmission";
  if (applicationStatus === "DRAFT") return "draft";
  return "pending";
}

export function courierCanResubmit(stage: CourierApplicationStage): boolean {
  return stage === "rejected" || stage === "resubmission";
}

/**
 * The one status a courier or an administrator reads for "where is this application?".
 * It is derived from the account status and the latest application so two badges can never
 * disagree: a never-submitted application is "not submitted", not "pending review".
 */
export type CourierLifecycle =
  | "not_submitted"
  | "submitted"
  | "approved"
  | "resubmission"
  | "rejected"
  | "suspended"
  | "deactivated";

export type CourierLifecycleTone = "neutral" | "accent" | "clay" | "success" | "danger";

export const COURIER_LIFECYCLE_LABEL_KEYS: Record<CourierLifecycle, string> = {
  not_submitted: "delivery.lifecycle.not_submitted",
  submitted: "delivery.lifecycle.submittedForReview",
  approved: "delivery.lifecycle.approved",
  resubmission: "delivery.lifecycle.resubmission",
  rejected: "delivery.lifecycle.rejected",
  suspended: "delivery.lifecycle.suspended",
  deactivated: "delivery.lifecycle.deactivated",
};

/** A seller-managed driver is reviewed by their seller, never by an administrator. */
export function courierLifecycleLabelKey(
  lifecycle: CourierLifecycle,
  registrationSource?: string | null,
): string {
  if (lifecycle === "submitted" && registrationSource === "SELLER_MANAGED") {
    return "delivery.lifecycle.submittedForSeller";
  }
  return COURIER_LIFECYCLE_LABEL_KEYS[lifecycle];
}

export function courierLifecycleTone(lifecycle: CourierLifecycle): CourierLifecycleTone {
  switch (lifecycle) {
    case "approved":
      return "success";
    case "submitted":
      return "accent";
    case "resubmission":
      return "clay";
    case "rejected":
    case "suspended":
      return "danger";
    default:
      return "neutral";
  }
}

export function courierApplicationLifecycle(
  accountStatus: CourierAccountStatus,
  applicationStatus: CourierApplicationStatus | null | undefined,
): CourierLifecycle {
  const stage = courierApplicationStage(accountStatus, applicationStatus);
  if (stage === "draft") return "not_submitted";
  if (stage === "pending") return applicationStatus ? "submitted" : "not_submitted";
  return stage;
}

/**
 * Identity may be supplied either as one flat National ID (every courier
 * verified so far) or as the separate front and back captures.
 */
const IDENTITY_FRONT_TYPE: DeliveryDocumentType = "NATIONAL_ID_FRONT";
const IDENTITY_BACK_TYPE: DeliveryDocumentType = "NATIONAL_ID_BACK";

const IDENTITY_SIDE_TYPES: readonly DeliveryDocumentType[] = [
  IDENTITY_FRONT_TYPE,
  IDENTITY_BACK_TYPE,
];

type IdentityDocumentLike = { type: DeliveryDocumentType; status?: DeliveryDocumentStatus };

function usableOfType(documents: readonly IdentityDocumentLike[], type: DeliveryDocumentType) {
  return documents.filter(
    (document) =>
      document.type === type &&
      document.status !== "REJECTED" &&
      document.status !== "RESUBMISSION_REQUIRED" &&
      document.status !== "EXPIRED",
  );
}

/** Something is on file for the identity requirement, however it was decided. */
export function hasIdentityDocumentOnFile(
  documents: readonly { type: DeliveryDocumentType }[],
): boolean {
  if (hasAnyDocument(documents, LEGACY_IDENTITY_TYPE)) return true;
  return IDENTITY_SIDE_TYPES.every((type) => hasAnyDocument(documents, type));
}

/**
 * A rejected or expired capture does not count as supplied, exactly as with the
 * old single image, so the courier is asked to provide it again.
 */
export function hasIdentityCapture(documents: readonly IdentityDocumentLike[]): boolean {
  if (usableOfType(documents, LEGACY_IDENTITY_TYPE).length > 0) return true;
  return IDENTITY_SIDE_TYPES.every((type) => usableOfType(documents, type).length > 0);
}

export function missingIdentityDocumentTypes(
  documents: readonly { type: DeliveryDocumentType }[],
): DeliveryDocumentType[] {
  if (hasAnyDocument(documents, LEGACY_IDENTITY_TYPE)) return [];
  return IDENTITY_SIDE_TYPES.filter((type) => !hasAnyDocument(documents, type));
}

export type CourierCompletionField =
  | "legalName"
  | "phone"
  | "residentialAddress"
  | "region"
  | "district"
  | "vehicleType"
  | "nationalIdDocument";

export const COURIER_COMPLETION_FIELD_LABEL_KEYS: Record<CourierCompletionField, string> = {
  legalName: "delivery.common.name",
  phone: "delivery.common.phone",
  residentialAddress: "auth.residentialAddress",
  region: "delivery.common.region",
  district: "delivery.common.district",
  vehicleType: "delivery.common.vehicleType",
  nationalIdDocument: "auth.nationalIdDocument",
};

export interface CourierCompletionDocument {
  type: DeliveryDocumentType;
  status: DeliveryDocumentStatus;
}

export interface CourierCompletionInput {
  legalName?: string | null;
  phone?: string | null;
  residentialAddress?: string | null;
  region?: string | null;
  district?: string | null;
  vehicle?: { type?: VehicleType | null } | null;
  documents?: readonly CourierCompletionDocument[];
}

export interface CourierProfileCompletion {
  completed: number;
  total: number;
  percent: number;
  missing: CourierCompletionField[];
}

/**
 * Completion is about whether the applicant supplied the details an
 * administrator needs. It must never imply approval or verification.
 */
export function computeCourierProfileCompletion(
  input: CourierCompletionInput,
): CourierProfileCompletion {
  const documents = input.documents ?? [];
  const checks: Array<[CourierCompletionField, boolean]> = [
    ["legalName", Boolean(input.legalName?.trim())],
    ["phone", Boolean(input.phone?.trim())],
    ["residentialAddress", Boolean(input.residentialAddress?.trim())],
    ["region", Boolean(input.region?.trim())],
    ["district", Boolean(input.district?.trim())],
    ["vehicleType", Boolean(input.vehicle?.type)],
    ["nationalIdDocument", hasIdentityCapture(documents)],
  ];

  const missing = checks.filter(([, complete]) => !complete).map(([field]) => field);
  const total = checks.length;
  const completed = total - missing.length;

  return {
    completed,
    total,
    percent: total === 0 ? 0 : Math.round((completed / total) * 100),
    missing,
  };
}

export interface CourierDocumentAttention {
  type: DeliveryDocumentType;
  status: DeliveryDocumentStatus;
  reviewNote: string | null;
}

export interface CourierDocumentIssues {
  missing: DeliveryDocumentType[];
  needsAttention: CourierDocumentAttention[];
}

/**
 * Document verification is derived from the documents an administrator has
 * actually reviewed. It never substitutes for the account approval status.
 */
export function getCourierVerificationState(
  documents: readonly {
    type: DeliveryDocumentType;
    status: DeliveryDocumentStatus;
  }[],
): CourierVerificationState {
  if (documents.length === 0) return "not_submitted";

  if (!hasIdentityDocumentOnFile(documents)) return "missing_required";

  if (
    documents.some(
      (document) =>
        document.status === "REJECTED" ||
        document.status === "RESUBMISSION_REQUIRED" ||
        document.status === "EXPIRED",
    )
  ) {
    return "needs_attention";
  }

  return documents.every((document) => document.status === "APPROVED") ? "verified" : "pending";
}

export function getCourierDocumentIssues(
  documents: readonly {
    type: DeliveryDocumentType;
    status: DeliveryDocumentStatus;
    reviewNote?: string | null;
  }[],
): CourierDocumentIssues {
  const missing = missingIdentityDocumentTypes(documents);

  const seen = new Set<DeliveryDocumentType>();
  const needsAttention: CourierDocumentAttention[] = [];

  for (const document of documents) {
    if (
      document.status !== "REJECTED" &&
      document.status !== "RESUBMISSION_REQUIRED" &&
      document.status !== "EXPIRED"
    ) {
      continue;
    }
    if (seen.has(document.type)) continue;
    seen.add(document.type);
    needsAttention.push({
      type: document.type,
      status: document.status,
      reviewNote: document.reviewNote ?? null,
    });
  }

  return { missing, needsAttention };
}
