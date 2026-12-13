import type {
  CourierRegistrationSource,
  DeliveryDocumentType,
  DocumentCaptureMethod,
  DocumentCaptureSurface,
  VehicleOwnerType,
  VehicleType,
} from "@/generated/prisma/enums";

/**
 * The one rule set for courier verification: which document slots an
 * application must hold, which may be captured through the desktop→phone QR
 * handoff, and which capture provenance each slot accepts. Both the
 * server-side gates and the Admin checklist read this module, so the two can
 * never drift apart. Framework-free, like `document-rules.ts`.
 */

/**
 * Motorised road vehicles require a licence and registration; a bicycle has
 * neither, and `OTHER` carries no inferable legal requirement, so it is
 * deliberately not required rather than guessed at.
 */
export const LICENCE_REQUIRED_VEHICLES: readonly VehicleType[] = [
  "MOTORCYCLE",
  "CAR",
  "VAN",
  "TRUCK",
];
export const REGISTRATION_REQUIRED_VEHICLES: readonly VehicleType[] = [
  "MOTORCYCLE",
  "CAR",
  "VAN",
  "TRUCK",
];

/** Only a vehicle owned by somebody else needs written authorization. */
export function isAuthorizationRequired(ownerType: VehicleOwnerType | null | undefined): boolean {
  return ownerType === "OTHER_PERSON" || ownerType === "OTHER_COMPANY";
}

/** Only motorised road vehicles are asked for a licence; null never demands one. */
export function isLicenceRequired(vehicleType: VehicleType | null | undefined): boolean {
  return (
    vehicleType !== null &&
    vehicleType !== undefined &&
    LICENCE_REQUIRED_VEHICLES.includes(vehicleType)
  );
}

export interface CourierVerificationSlot {
  /**
   * The one slot identifier: the `DeliveryDocumentType` / `CourierHandoffSlot` enum value every
   * capture, handoff and watch route validates against. A second spelling of the slot is how the
   * page came to send names the server had never heard of.
   */
  type: DeliveryDocumentType;
  labelKey: string;
  hintKey: string;
  /** Selfie must come from a live camera, never a gallery file. */
  cameraOnly: boolean;
  acceptsPdf: boolean;
  /** Only the selfie travels by QR: it is the one capture a desktop camera cannot honestly provide. */
  handoff: boolean;
}

export const COURIER_VERIFICATION_SLOTS: readonly CourierVerificationSlot[] = [
  {
    type: "NATIONAL_ID_FRONT",
    labelKey: "delivery.verification.slots.NATIONAL_ID_FRONT",
    hintKey: "delivery.verification.hints.NATIONAL_ID_FRONT",
    cameraOnly: false,
    acceptsPdf: true,
    handoff: false,
  },
  {
    type: "NATIONAL_ID_BACK",
    labelKey: "delivery.verification.slots.NATIONAL_ID_BACK",
    hintKey: "delivery.verification.hints.NATIONAL_ID_BACK",
    cameraOnly: false,
    acceptsPdf: true,
    handoff: false,
  },
  {
    type: "SELFIE",
    labelKey: "delivery.verification.slots.SELFIE",
    hintKey: "delivery.verification.hints.SELFIE",
    cameraOnly: true,
    acceptsPdf: false,
    handoff: true,
  },
  {
    type: "DRIVING_LICENCE",
    labelKey: "delivery.verification.slots.DRIVING_LICENCE",
    hintKey: "delivery.verification.hints.DRIVING_LICENCE",
    cameraOnly: false,
    acceptsPdf: true,
    handoff: false,
  },
  {
    type: "VEHICLE_PHOTO",
    labelKey: "delivery.verification.slots.VEHICLE_PHOTO",
    hintKey: "delivery.verification.hints.VEHICLE_PHOTO",
    cameraOnly: false,
    acceptsPdf: true,
    handoff: false,
  },
  {
    type: "VEHICLE_REGISTRATION",
    labelKey: "delivery.verification.slots.VEHICLE_REGISTRATION",
    hintKey: "delivery.verification.hints.VEHICLE_REGISTRATION",
    cameraOnly: false,
    acceptsPdf: true,
    handoff: false,
  },
  {
    type: "VEHICLE_AUTHORIZATION",
    labelKey: "delivery.verification.slots.VEHICLE_AUTHORIZATION",
    hintKey: "delivery.verification.hints.VEHICLE_AUTHORIZATION",
    cameraOnly: false,
    acceptsPdf: true,
    handoff: false,
  },
] as const;

const SLOT_BY_TYPE = new Map(COURIER_VERIFICATION_SLOTS.map((slot) => [slot.type, slot]));

export function courierVerificationSlotByType(
  type: DeliveryDocumentType,
): CourierVerificationSlot | null {
  return SLOT_BY_TYPE.get(type) ?? null;
}

/** Whether a slot may be minted into a desktop→phone QR at all. Only the selfie may. */
export function isCourierHandoffAllowed(type: string): boolean {
  return SLOT_BY_TYPE.get(type as DeliveryDocumentType)?.handoff === true;
}

/**
 * The registration source decides who reviews the courier and what they must
 * show. Stored explicitly on `courier_profiles.registration_source`; the
 * `vendor_id` pointer alone is never the answer.
 */
export function isSellerManagedCourier(registrationSource: string | null | undefined): boolean {
  return registrationSource === "SELLER_MANAGED";
}

/**
 * The slots a given application must hold. `ownerType` is null for applicants
 * who have not stated ownership yet (legacy rows), which never adds the
 * authorization demand retroactively.
 *
 * A seller-managed driver is vetted by their own seller against two items
 * only — the NIDA document (both card faces; a legacy single image satisfies)
 * and a live selfie. Driving licence, licence class, vehicle registration and
 * the independent vehicle-verification demands must never leak into that flow.
 */
export function requiredVerificationSlots(input: {
  vehicleType: VehicleType | null;
  ownerType: VehicleOwnerType | null;
  registrationSource?: CourierRegistrationSource | string | null;
}): DeliveryDocumentType[] {
  if (isSellerManagedCourier(input.registrationSource)) {
    return ["NATIONAL_ID_FRONT", "NATIONAL_ID_BACK", "SELFIE"];
  }
  const slots: DeliveryDocumentType[] = ["NATIONAL_ID_FRONT", "NATIONAL_ID_BACK", "SELFIE"];
  if (isLicenceRequired(input.vehicleType)) slots.push("DRIVING_LICENCE");
  slots.push("VEHICLE_PHOTO", "VEHICLE_REGISTRATION");
  if (isAuthorizationRequired(input.ownerType)) slots.push("VEHICLE_AUTHORIZATION");
  return slots;
}

export const COURIER_VERIFICATION_HANDOFF_PATH = "/courier/register/verification/handoff";

/**
 * The phone-facing URL a courier QR or copy-link carries. Kept beside the slot rules so the page,
 * the handoff API and the tests all agree on one shape; the token rides a query parameter and is
 * spent by the render that redeems it, never by a redirect.
 */
export function courierHandoffCaptureUrl(origin: string, token: string): string {
  return `${origin}${COURIER_VERIFICATION_HANDOFF_PATH}?handoff=${encodeURIComponent(token)}`;
}

/**
 * A selfie is the one capture whose evidential value depends on being live:
 * a gallery file is rejected regardless of which device offered it, and a
 * desktop webcam frame no longer proves the seller's own phone was in hand,
 * so the phone surfaces are the accepted origins.
 */
export function captureProvenanceAllowed(input: {
  type: DeliveryDocumentType;
  captureMethod: DocumentCaptureMethod;
  captureSurface: DocumentCaptureSurface;
}): boolean {
  const slot = SLOT_BY_TYPE.get(input.type);
  if (!slot) return false;
  if (!slot.cameraOnly) return true;
  return (
    input.captureMethod === "CAMERA" &&
    (input.captureSurface === "MOBILE_DIRECT" || input.captureSurface === "MOBILE_HANDOFF")
  );
}
