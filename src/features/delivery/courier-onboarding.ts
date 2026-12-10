/**
 * The courier registration step machine.
 *
 * Mirrors `src/features/vendors/onboarding.ts` on purpose: no framework imports, no database
 * access, and completion derived only from persisted facts. A courier step is finished when the
 * rows it owns actually exist, so closing a tab, refreshing, or signing out cannot move an
 * applicant to the wrong page. Nothing here reads a query string or browser storage.
 */

export type CourierOnboardingStep = "account" | "personal" | "identity" | "vehicle" | "service";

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
  make: { max: 80 },
  model: { max: 80 },
  plateNumber: { max: 24 },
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
    id: "identity",
    href: "/courier/register/identity",
    labelKey: "delivery.courierOnboarding.steps.identity",
  },
  {
    id: "vehicle",
    href: "/courier/register/vehicle",
    labelKey: "delivery.courierOnboarding.steps.vehicle",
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
  } | null;
  /** Live (`deletedAt: null`) document types attached to the current application. */
  documentTypes: readonly string[];
  vehicleCount: number;
  serviceAreaCount: number;
  /** True once the application has left DRAFT, so review is closed. */
  submitted: boolean;
}

export function emptyCourierOnboardingState(): CourierOnboardingState {
  return {
    profile: null,
    documentTypes: [],
    vehicleCount: 0,
    serviceAreaCount: 0,
    submitted: false,
  };
}

const filled = (value: string | null | undefined) => Boolean(value && value.trim().length > 0);

/** Same rule the approval policy uses: one merged card, or both faces of it. */
export function hasNationalIdCapture(documentTypes: readonly string[]): boolean {
  return (
    documentTypes.includes(NATIONAL_ID_LEGACY) ||
    (documentTypes.includes(NATIONAL_ID_FRONT) && documentTypes.includes(NATIONAL_ID_BACK))
  );
}

export function stepIndexOf(step: CourierOnboardingStep): number {
  const index = COURIER_ONBOARDING_STEPS.findIndex((entry) => entry.id === step);
  return index < 0 ? 0 : index;
}

export function courierOnboardingHref(step: CourierOnboardingStep | "review"): string {
  if (step === "review") return "/courier/register/review";
  return COURIER_ONBOARDING_STEPS.find((entry) => entry.id === step)?.href ?? "/courier/register";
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
    case "identity":
      return hasNationalIdCapture(state.documentTypes);
    case "vehicle":
      return state.vehicleCount > 0;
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
