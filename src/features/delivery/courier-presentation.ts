import {
  canOpenCourierStep,
  courierOnboardingHref,
  isCourierStepComplete,
  isCourierVerificationComplete,
  toRegistrationOwnerType,
  toRegistrationVehicleType,
  type CourierOnboardingState,
  type CourierOnboardingStep,
} from "@/features/delivery/courier-onboarding";
import {
  isLicenceRequired,
  isSellerManagedCourier,
  requiredVerificationSlots,
} from "@/features/delivery/verification-rules";

export type CourierPresentationStepKey =
  "personal" | "identity" | "licence" | "vehicle" | "documents" | "review";

export type CourierPresentationStepStatus = "done" | "current" | "pending";

export interface CourierPresentationStep {
  key: CourierPresentationStepKey;
  index: number;
  labelKey: string;
  status: CourierPresentationStepStatus;
  href: string | null;
}

const LABEL_KEYS: Record<CourierPresentationStepKey, string> = {
  personal: "delivery.courierApp.application.steps.personal",
  identity: "delivery.courierApp.application.steps.identity",
  licence: "delivery.courierApp.application.steps.licence",
  vehicle: "delivery.courierApp.application.steps.vehicle",
  documents: "delivery.courierApp.application.steps.documents",
  review: "delivery.courierApp.application.steps.review",
};

/**
 * Maps the persisted four-step registration machine onto the six-step application view without
 * changing what the server accepts. Every status is derived from stored facts only.
 */
export function courierPresentationSteps(
  state: CourierOnboardingState,
  active: CourierOnboardingStep | "review" | null,
): CourierPresentationStep[] {
  const sellerManaged = isSellerManagedCourier(state.registrationSource);
  const vehicleType = toRegistrationVehicleType(state.vehicle?.type ?? null);
  const ownerType = toRegistrationOwnerType(state.vehicle?.ownerType ?? null);
  const requiredSlots = requiredVerificationSlots({
    vehicleType,
    ownerType,
    registrationSource: state.registrationSource,
  });

  const hasType = (type: string) =>
    state.documentTypes.includes(type) ||
    ((type === "NATIONAL_ID_FRONT" || type === "NATIONAL_ID_BACK") &&
      state.documentTypes.includes("NATIONAL_ID"));

  const identitySlots = requiredSlots.filter(
    (type) => type === "NATIONAL_ID_FRONT" || type === "NATIONAL_ID_BACK" || type === "SELFIE",
  );
  const identityDone =
    identitySlots.length > 0 &&
    identitySlots.every(
      (type) => (type === "SELFIE" && state.verificationSkipped) || hasType(type),
    );

  const licenceRequired = !sellerManaged && isLicenceRequired(vehicleType);
  const licenceDone = sellerManaged
    ? true
    : vehicleType === null
      ? false
      : !licenceRequired
        ? true
        : Boolean(state.profile?.licenceNumber?.trim() && state.profile?.licenceClass?.trim()) &&
          hasType("DRIVING_LICENCE");

  const vehicle = state.vehicle;
  const vehicleBaseDone = Boolean(
    vehicle &&
    vehicle.make.trim() &&
    vehicle.model.trim() &&
    vehicle.plateNumber.trim() &&
    vehicle.ownerType &&
    (!requiredSlots.includes("VEHICLE_AUTHORIZATION") || vehicle.ownerName?.trim()),
  );
  const vehicleDocsDone = requiredSlots
    .filter((type) => type.startsWith("VEHICLE_"))
    .every((type) => hasType(type));
  const vehicleDone = sellerManaged ? true : vehicleBaseDone && vehicleDocsDone;

  const documentsDone = isCourierVerificationComplete(state);

  const personalDone =
    isCourierStepComplete("account", state) && isCourierStepComplete("personal", state);
  const serviceDone = isCourierStepComplete("service", state);
  const submitted = state.submitted;

  const doneByKey: Record<CourierPresentationStepKey, boolean> = {
    personal: personalDone,
    identity: identityDone,
    licence: licenceDone,
    vehicle: vehicleDone,
    documents: documentsDone,
    review: serviceDone && submitted,
  };

  const verificationStepKeys: CourierPresentationStepKey[] = [
    "identity",
    "licence",
    "vehicle",
    "documents",
  ];
  const activeVerificationKey =
    active === "verification"
      ? (verificationStepKeys.find((key) => !doneByKey[key]) ?? null)
      : null;

  const currentKey: CourierPresentationStepKey | null =
    active === "account" || active === "personal"
      ? "personal"
      : active === "verification"
        ? (activeVerificationKey ?? "documents")
        : active === "service" || active === "review"
          ? "review"
          : null;

  const keys: CourierPresentationStepKey[] = [
    "personal",
    "identity",
    "licence",
    "vehicle",
    "documents",
    "review",
  ];

  const canOpenPersonal = canOpenCourierStep("personal", state);
  const canOpenVerification = canOpenCourierStep("verification", state);
  const canOpenService = canOpenCourierStep("service", state);

  return keys.map((key, offset) => {
    const done = doneByKey[key];
    const status: CourierPresentationStepStatus = done
      ? "done"
      : currentKey === key
        ? "current"
        : "pending";

    let href: string | null = null;
    if (key === "personal") {
      if (active !== "account" && active !== "personal" && (done || canOpenPersonal)) {
        href = done ? courierOnboardingHref("personal") : courierOnboardingHref("account");
      }
      if (active === "personal") href = null;
    } else if (
      key === "identity" ||
      key === "licence" ||
      key === "vehicle" ||
      key === "documents"
    ) {
      if (active !== "verification" && canOpenVerification) {
        href = courierOnboardingHref("verification");
      }
    } else if (active !== "service" && active !== "review") {
      if (serviceDone) href = courierOnboardingHref("review");
      else if (canOpenService) href = courierOnboardingHref("service");
    }

    return {
      key,
      index: offset + 1,
      labelKey: LABEL_KEYS[key],
      status,
      href,
    };
  });
}
