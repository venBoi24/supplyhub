/**
 * The courier registration step machine.
 *
 * Mirrors `src/features/vendors/onboarding.ts` on purpose: no framework imports, no database
 * access, and completion derived only from persisted facts. A courier step is finished when the
 * rows it owns actually exist, so closing a tab, refreshing, or signing out cannot move an
 * applicant to the wrong page. Nothing here reads a query string or browser storage.
 */

import {
  isAuthorizationRequired,
  isLicenceRequired,
  isSellerManagedCourier,
  requiredVerificationSlots,
} from "@/features/delivery/verification-rules";
import type {
  CourierRegistrationSource,
  DeliveryDocumentStatus,
  DeliveryDocumentType,
  VehicleOwnerType,
  VehicleType,
} from "@/generated/prisma/enums";

export type CourierOnboardingStep = "account" | "personal" | "verification" | "service";

/** Live document types that satisfy the identity step. */
const NATIONAL_ID_LEGACY = "NATIONAL_ID";
const NATIONAL_ID_FRONT = "NATIONAL_ID_FRONT";
const NATIONAL_ID_BACK = "NATIONAL_ID_BACK";

/** Region and district seed the profile row, so the account step has to collect them. */
export const COURIER_ACCOUNT_STEP_LIMITS = {
  name: { min: 2, max: 80 },
  legalName: { min: 2, max: 160 },
  phone: { min: 7, max: 24 },
  password: { min: 12, max: 128 },
  region: { min: 2, max: 80 },
  district: { min: 2, max: 80 },
} as const;

export const COURIER_PERSONAL_STEP_LIMITS = {
  residentialAddress: { min: 5, max: 400 },
  emergencyContactName: { min: 2, max: 160 },
  emergencyContactPhone: { min: 7, max: 20 },
} as const;

export const COURIER_IDENTITY_STEP_LIMITS = {
  nationalIdNumber: { min: 5, max: 40 },
  licenceNumber: { min: 3, max: 40 },
  licenceClass: { min: 1, max: 24 },
} as const;

export const COURIER_VEHICLE_STEP_LIMITS = {
  make: { min: 2, max: 80 },
  model: { min: 2, max: 80 },
  plateNumber: { min: 2, max: 24 },
  capacityKgMax: 100000,
} as const;

export const COURIER_SERVICE_STEP_LIMITS = {
  availabilityPreference: { max: 120 },
  experienceNote: { max: 1000 },
  serviceAreas: { max: 600 },
  serviceAreaLines: 10,
} as const;

export const COURIER_VEHICLE_TYPES = [
  "BICYCLE",
  "MOTORCYCLE",
  "CAR",
  "VAN",
  "TRUCK",
  "OTHER",
] as const;

export const COURIER_VEHICLE_OWNER_TYPES = ["SELF", "OTHER_PERSON", "OTHER_COMPANY"] as const;

export const COURIER_AVAILABILITY_PREFERENCES = [
  "ANY",
  "WEEKDAYS",
  "WEEKENDS",
  "EVENINGS",
] as const;

export interface CourierOnboardingStepDefinition {
  readonly id: CourierOnboardingStep;
  readonly href: string;
  readonly labelKey: string;
}

export const COURIER_ONBOARDING_STEPS = [
  {
    id: "account",
    href: "/courier/register/account",
    labelKey: "delivery.courierOnboarding.steps.account",
  },
  {
    id: "personal",
    href: "/courier/register/personal",
    labelKey: "delivery.courierOnboarding.steps.personal",
  },
  {
    id: "verification",
    href: "/courier/register/verification",
    labelKey: "delivery.courierOnboarding.steps.verification",
  },
  {
    id: "service",
    href: "/courier/register/service",
    labelKey: "delivery.courierOnboarding.steps.service",
  },
] as const satisfies readonly CourierOnboardingStepDefinition[];

export const COURIER_ONBOARDING_STEP_COUNT = COURIER_ONBOARDING_STEPS.length;

export interface CourierOnboardingState {
  /** The `courier_profiles` row created with the account, or null before step one. */
  profile: {
    legalName: string;
    residentialAddress: string | null;
    region: string;
    district: string;
    /** Kept on the profile as the single licence source of truth. */
    nationalIdNumber: string | null;
    licenceNumber: string | null;
    licenceClass: string | null;
  } | null;
  /**
   * `courier_profiles.registration_source` — the authoritative answer to "who owns this
   * application", never inferred from `vendor_id`. Null before a profile exists, which
   * behaves like the independent route.
   */
  registrationSource: CourierRegistrationSource | null;
  /** Live (`deletedAt: null`) document types attached to the current application. */
  documentTypes: readonly string[];
  /** The live vehicle's answers, or null while no vehicle row exists. */
  vehicle: {
    type: string | null;
    make: string;
    model: string;
    plateNumber: string;
    ownerType: string | null;
    ownerName: string | null;
  } | null;
  vehicleCount: number;
  serviceAreaCount: number;
  /** True once the applicant deliberately skipped the live selfie for now. */
  verificationSkipped: boolean;
  /** True once the application has left DRAFT, so review is closed. */
  submitted: boolean;
}

export function emptyCourierOnboardingState(): CourierOnboardingState {
  return {
    profile: null,
    registrationSource: null,
    documentTypes: [],
    vehicle: null,
    vehicleCount: 0,
    serviceAreaCount: 0,
    verificationSkipped: false,
    submitted: false,
  };
}

const filled = (value: string | null | undefined) => Boolean(value && value.trim().length > 0);

/** Row strings arrive as enum names; an unrecognised one is treated as unset, never guessed at. */
export function toRegistrationVehicleType(value: string | null): VehicleType | null {
  return COURIER_VEHICLE_TYPES.find((entry) => entry === value) ?? null;
}

export function toRegistrationOwnerType(value: string | null): VehicleOwnerType | null {
  return value === "SELF" || value === "OTHER_PERSON" || value === "OTHER_COMPANY" ? value : null;
}

export function stepIndexOf(step: CourierOnboardingStep): number {
  const index = COURIER_ONBOARDING_STEPS.findIndex((entry) => entry.id === step);
  return index < 0 ? 0 : index;
}

export function courierOnboardingHref(step: CourierOnboardingStep | "review"): string {
  if (step === "review") return "/courier/register/review";
  return COURIER_ONBOARDING_STEPS.find((entry) => entry.id === step)?.href ?? "/courier/register";
}

/**
 * Every document the consolidated verification step demands of this shape of application, checked
 * against the live document types. A legacy single National ID image satisfies both card faces,
 * exactly as it does in the approval policy, so nobody is asked to re-photograph a card that was
 * already accepted.
 */
export function hasVerificationDocuments(
  documentTypes: readonly string[],
  vehicleType: VehicleType | null,
  ownerType: VehicleOwnerType | null,
  registrationSource?: CourierRegistrationSource | string | null,
  selfieSkipped = false,
): boolean {
  return requiredVerificationSlots({ vehicleType, ownerType, registrationSource }).every(
    (type) =>
      (selfieSkipped && type === "SELFIE") ||
      documentTypes.includes(type) ||
      ((type === NATIONAL_ID_FRONT || type === NATIONAL_ID_BACK) &&
        documentTypes.includes(NATIONAL_ID_LEGACY)),
  );
}

/**
 * The verification step is finished only when the vehicle's mandatory answers are on the live row,
 * ownership has been stated (and the owner named when the vehicle is not the courier's own), the
 * licence details are on the profile when the vehicle needs a licence, and every mandatory document
 * slot holds a live capture. A bare document count would let an applicant reach review with an
 * undocumented, unnamed vehicle the administrator cannot decide on.
 *
 * A seller-managed driver owes exactly the two vetting items — NIDA and a live selfie. Vehicle
 * answers, ownership, licence details and every independent vehicle document are demands of the
 * independent route and must never gate this one.
 */
export function isCourierVerificationComplete(state: CourierOnboardingState): boolean {
  if (isSellerManagedCourier(state.registrationSource)) {
    return hasVerificationDocuments(state.documentTypes, null, null, state.registrationSource);
  }

  const vehicle = state.vehicle;
  if (!vehicle || !filled(vehicle.make) || !filled(vehicle.model) || !filled(vehicle.plateNumber)) {
    return false;
  }

  const vehicleType = toRegistrationVehicleType(vehicle.type);
  const ownerType = toRegistrationOwnerType(vehicle.ownerType);

  // A fresh submission always states ownership; legacy rows stay readable, never auto-approvable.
  if (ownerType === null) return false;
  if (isAuthorizationRequired(ownerType) && !filled(vehicle.ownerName)) return false;

  if (
    isLicenceRequired(vehicleType) &&
    (!filled(state.profile?.licenceNumber) || !filled(state.profile?.licenceClass))
  ) {
    return false;
  }

  return hasVerificationDocuments(
    state.documentTypes,
    vehicleType,
    ownerType,
    state.registrationSource,
    state.verificationSkipped,
  );
}

export interface CourierDocumentSlotState {
  type: DeliveryDocumentType;
  /** Newest capture's status for this slot, or null when nothing is on file. */
  status: DeliveryDocumentStatus | null;
  /** True when a live selfie was deferred and nothing is on file for it. */
  deferred: boolean;
  /** A capture a reviewer has not refused is on file, or the selfie was deferred. */
  satisfied: boolean;
}

const REFUSED_DOCUMENT_STATUSES: readonly string[] = [
  "REJECTED",
  "RESUBMISSION_REQUIRED",
  "EXPIRED",
];

/**
 * The required slots for this application with the real state of their newest capture. The
 * approval policy and the dashboard checklist both read this shape, so a rejected capture is
 * named as a requirement still outstanding rather than silently counted as uploaded.
 */
export function requiredDocumentSlotStates(input: {
  /** Oldest first, the order the onboarding row loads them in. */
  documents: readonly { type: string; status: string }[];
  vehicleType: string | null;
  ownerType: string | null;
  registrationSource?: string | null;
  selfieSkipped?: boolean;
}): CourierDocumentSlotState[] {
  const slots = requiredVerificationSlots({
    vehicleType: toRegistrationVehicleType(input.vehicleType),
    ownerType: toRegistrationOwnerType(input.ownerType),
    registrationSource: input.registrationSource,
  });

  const newest = (type: string) => {
    let found: { type: string; status: string } | undefined;
    for (const document of input.documents) {
      if (document.type === type) found = document;
    }
    return found;
  };

  return slots.map((type) => {
    const direct = newest(type);
    const legacy =
      type === "NATIONAL_ID_FRONT" || type === "NATIONAL_ID_BACK"
        ? newest(NATIONAL_ID_LEGACY)
        : undefined;
    const capture = direct ?? legacy;

    if (!capture && type === "SELFIE" && input.selfieSkipped) {
      return { type, status: null, deferred: true, satisfied: true };
    }
    if (!capture) {
      return { type, status: null, deferred: false, satisfied: false };
    }
    const status = capture.status as DeliveryDocumentStatus;
    return {
      type,
      status,
      deferred: false,
      satisfied: !REFUSED_DOCUMENT_STATUSES.includes(status),
    };
  });
}

export function isCourierStepComplete(
  step: CourierOnboardingStep,
  state: CourierOnboardingState,
): boolean {
  switch (step) {
    case "account":
      return state.profile !== null && filled(state.profile.legalName);
    case "personal":
      return filled(state.profile?.residentialAddress);
    case "verification":
      return isCourierVerificationComplete(state);
    case "service":
      return state.serviceAreaCount > 0;
  }
}

/** A step may only be opened when every earlier step is finished. */
export function canOpenCourierStep(
  step: CourierOnboardingStep,
  state: CourierOnboardingState,
): boolean {
  const index = stepIndexOf(step);
  if (index === 0) return true;

  return COURIER_ONBOARDING_STEPS.slice(0, index).every((entry) =>
    isCourierStepComplete(entry.id, state),
  );
}

/** The step to show next, or `"review"` once every answer is in. */
export function currentCourierOnboardingStep(
  state: CourierOnboardingState,
): CourierOnboardingStep | "review" {
  for (const entry of COURIER_ONBOARDING_STEPS) {
    if (!isCourierStepComplete(entry.id, state)) return entry.id;
  }

  return "review";
}

export function completedCourierStepCount(state: CourierOnboardingState): number {
  return COURIER_ONBOARDING_STEPS.filter((entry) => isCourierStepComplete(entry.id, state)).length;
}
