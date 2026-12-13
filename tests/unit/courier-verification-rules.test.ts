// @vitest-environment node

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  COURIER_VERIFICATION_SLOTS,
  captureProvenanceAllowed,
  courierVerificationSlotByType,
  isAuthorizationRequired,
  isCourierHandoffAllowed,
  isLicenceRequired,
  isSellerManagedCourier,
  requiredVerificationSlots,
} from "@/features/delivery/verification-rules";
import { createTranslator, loadDictionary } from "@/i18n/dictionary";
import { LOCALES } from "@/i18n/config";
import {
  CourierHandoffSlot,
  DeliveryDocumentType,
  DocumentCaptureMethod,
  DocumentCaptureSurface,
  VehicleOwnerType,
} from "@/generated/prisma/enums";
import type { VehicleType } from "@/generated/prisma/enums";

const IDENTITY = ["NATIONAL_ID_FRONT", "NATIONAL_ID_BACK", "SELFIE"];
const MOTOR_PAPERWORK = ["VEHICLE_PHOTO", "VEHICLE_REGISTRATION"];

describe("the courier verification slots", () => {
  it("cover exactly the handoff slots the database enum knows about", () => {
    expect(COURIER_VERIFICATION_SLOTS.map((slot) => slot.type).sort()).toEqual(
      [...Object.values(CourierHandoffSlot)].sort(),
    );
  });

  it("identify every slot by a real document-type enum value", () => {
    // The capture, handoff, beat, cancel and watch routes all validate the wire `slot` against
    // these enums. A slot config spelling the type any other way is what made the page report
    // "Unknown document type." for a perfectly good National ID.
    const types = COURIER_VERIFICATION_SLOTS.map((slot) => slot.type);
    expect(new Set(types).size).toBe(types.length);
    for (const type of types) {
      expect(Object.values(DeliveryDocumentType)).toContain(type);
      expect(Object.values(CourierHandoffSlot)).toContain(type);
    }
  });

  it("give every slot matching i18n keys and a type lookup", () => {
    for (const slot of COURIER_VERIFICATION_SLOTS) {
      expect(slot.labelKey).toBe(`delivery.verification.slots.${slot.type}`);
      expect(slot.hintKey).toBe(`delivery.verification.hints.${slot.type}`);
      expect(courierVerificationSlotByType(slot.type)).toBe(slot);
    }
  });

  it("make the selfie the only camera-only, non-pdf slot", () => {
    const cameraOnly = COURIER_VERIFICATION_SLOTS.filter((slot) => slot.cameraOnly);
    expect(cameraOnly.map((slot) => slot.type)).toEqual(["SELFIE"]);
    expect(
      COURIER_VERIFICATION_SLOTS.filter((slot) => !slot.acceptsPdf).map((slot) => slot.type),
    ).toEqual(["SELFIE"]);
  });

  it("restricts the QR handoff to the selfie alone", () => {
    const handoffSlots = COURIER_VERIFICATION_SLOTS.filter((slot) => slot.handoff);
    expect(handoffSlots.map((slot) => slot.type)).toEqual(["SELFIE"]);
    for (const slot of COURIER_VERIFICATION_SLOTS) {
      expect(isCourierHandoffAllowed(slot.type)).toBe(slot.type === "SELFIE");
    }
    expect(isCourierHandoffAllowed("NOT_A_SLOT")).toBe(false);
  });

  it("refuse lookups for anything that is not a slot", () => {
    expect(courierVerificationSlotByType("PROFILE_PHOTO")).toBeNull();
    // The retired camelCase spellings must never resolve again.
    expect(courierVerificationSlotByType("nationalIdFront" as DeliveryDocumentType)).toBeNull();
  });
});

describe("slot user-facing text", () => {
  it.each([...LOCALES])("resolves every slot label and hint under %s", async (locale) => {
    const t = createTranslator(await loadDictionary(locale));
    for (const slot of COURIER_VERIFICATION_SLOTS) {
      expect(t(slot.labelKey)).not.toBe(slot.labelKey);
      expect(t(slot.hintKey)).not.toBe(slot.hintKey);
    }
  });
});

describe("the verification pages", () => {
  const pages = [
    "src/app/(courier)/courier/register/verification/page.tsx",
    "src/app/(courier)/courier/register/verification/handoff/page.tsx",
  ];

  it.each(pages)("%s hands CourierSlotCard the enum value, never an alias", (file) => {
    const source = readFileSync(join(process.cwd(), file), "utf8");
    expect(source).toContain("slot={slot.type}");
    expect(source).not.toMatch(/slot\.field|courierVerificationSlotByField/);
  });

  it("the desktop page offers the handoff only where the rule allows it", () => {
    const source = readFileSync(
      join(process.cwd(), "src/app/(courier)/courier/register/verification/page.tsx"),
      "utf8",
    );
    expect(source).toContain("allowHandoff={slot.handoff}");
    expect(source).not.toMatch(/allowHandoff\s*(=|>)\s*(true)?\s*[/>]/);
  });
});

describe("requiredVerificationSlots", () => {
  it.each(["MOTORCYCLE", "CAR", "VAN", "TRUCK"] as VehicleType[])(
    "demands licence paperwork for a %s owned by the courier",
    (vehicleType) => {
      expect(requiredVerificationSlots({ vehicleType, ownerType: "SELF" })).toEqual([
        ...IDENTITY,
        "DRIVING_LICENCE",
        ...MOTOR_PAPERWORK,
      ]);
    },
  );

  it.each([["BICYCLE"], ["OTHER"], [null]] as [VehicleType | null][])(
    "skips the licence for a %s",
    (vehicleType) => {
      expect(requiredVerificationSlots({ vehicleType, ownerType: "SELF" })).toEqual([
        ...IDENTITY,
        ...MOTOR_PAPERWORK,
      ]);
    },
  );

  it.each([["OTHER_PERSON"], ["OTHER_COMPANY"]] as [VehicleOwnerType][])(
    "adds the authorization letter for a vehicle owned by %s",
    (ownerType) => {
      expect(requiredVerificationSlots({ vehicleType: "BICYCLE", ownerType }).at(-1)).toBe(
        "VEHICLE_AUTHORIZATION",
      );
    },
  );

  it("never retroactively demands authorization from a legacy row without an owner", () => {
    expect(requiredVerificationSlots({ vehicleType: "CAR", ownerType: null })).toEqual([
      ...IDENTITY,
      "DRIVING_LICENCE",
      ...MOTOR_PAPERWORK,
    ]);
    expect(isAuthorizationRequired(null)).toBe(false);
    expect(isAuthorizationRequired(undefined)).toBe(false);
    expect(isAuthorizationRequired("SELF")).toBe(false);
  });

  it("never demands a licence when no vehicle has been registered yet", () => {
    expect(isLicenceRequired(null)).toBe(false);
    expect(isLicenceRequired(undefined)).toBe(false);
  });
});

describe("captureProvenanceAllowed", () => {
  const liveOn = (
    captureMethod: DocumentCaptureMethod,
    captureSurface: DocumentCaptureSurface,
  ) => ({ type: "SELFIE" as const, captureMethod, captureSurface });

  it("accepts a selfie only from a live camera on a phone surface", () => {
    expect(
      captureProvenanceAllowed(
        liveOn(DocumentCaptureMethod.CAMERA, DocumentCaptureSurface.MOBILE_DIRECT),
      ),
    ).toBe(true);
    expect(
      captureProvenanceAllowed(
        liveOn(DocumentCaptureMethod.CAMERA, DocumentCaptureSurface.MOBILE_HANDOFF),
      ),
    ).toBe(true);
  });

  it("rejects a desktop webcam frame and any gallery upload for the selfie", () => {
    expect(
      captureProvenanceAllowed(
        liveOn(DocumentCaptureMethod.CAMERA, DocumentCaptureSurface.DESKTOP),
      ),
    ).toBe(false);
    expect(
      captureProvenanceAllowed(
        liveOn(DocumentCaptureMethod.FILE_UPLOAD, DocumentCaptureSurface.MOBILE_DIRECT),
      ),
    ).toBe(false);
    expect(
      captureProvenanceAllowed(
        liveOn(DocumentCaptureMethod.FILE_UPLOAD, DocumentCaptureSurface.MOBILE_HANDOFF),
      ),
    ).toBe(false);
    expect(
      captureProvenanceAllowed(
        liveOn(DocumentCaptureMethod.FILE_UPLOAD, DocumentCaptureSurface.DESKTOP),
      ),
    ).toBe(false);
  });

  it("accepts any provenance for the document slots and rejects unknown types", () => {
    for (const type of ["NATIONAL_ID_FRONT", "VEHICLE_AUTHORIZATION"] as const) {
      for (const captureMethod of Object.values(DocumentCaptureMethod)) {
        for (const captureSurface of Object.values(DocumentCaptureSurface)) {
          expect(captureProvenanceAllowed({ type, captureMethod, captureSurface })).toBe(true);
        }
      }
    }

    expect(
      captureProvenanceAllowed({
        type: "PROFILE_PHOTO",
        captureMethod: DocumentCaptureMethod.CAMERA,
        captureSurface: DocumentCaptureSurface.MOBILE_DIRECT,
      }),
    ).toBe(false);
  });
});

describe("requiredVerificationSlots by registration source", () => {
  it("demands exactly the NIDA card and a live selfie from a seller-managed driver", () => {
    expect(
      requiredVerificationSlots({
        vehicleType: "CAR",
        ownerType: "SELF",
        registrationSource: "SELLER_MANAGED",
      }),
    ).toEqual(IDENTITY);
  });

  it("never leaks licence, vehicle or authorization demands into the seller-managed flow", () => {
    // The exact shape that pushed an undocumented vehicle into the old flow: borrowed motorised
    // vehicle. None of it may gate a seller-managed driver.
    const slots = requiredVerificationSlots({
      vehicleType: "TRUCK",
      ownerType: "OTHER_COMPANY",
      registrationSource: "SELLER_MANAGED",
    });
    expect(slots).not.toContain("DRIVING_LICENCE");
    expect(slots).not.toContain("VEHICLE_PHOTO");
    expect(slots).not.toContain("VEHICLE_REGISTRATION");
    expect(slots).not.toContain("VEHICLE_AUTHORIZATION");
  });

  it("keeps the independent route byte-identical whether or not the source is passed", () => {
    for (const [vehicleType, ownerType] of [
      ["CAR", "SELF"],
      ["BICYCLE", "SELF"],
      ["TRUCK", "OTHER_PERSON"],
      [null, null],
    ] as const) {
      expect(
        requiredVerificationSlots({ vehicleType, ownerType, registrationSource: "INDEPENDENT" }),
      ).toEqual(requiredVerificationSlots({ vehicleType, ownerType }));
      expect(
        requiredVerificationSlots({ vehicleType, ownerType, registrationSource: null }),
      ).toEqual(requiredVerificationSlots({ vehicleType, ownerType }));
    }
  });

  it("answers isSellerManagedCourier only for the stored SELLER_MANAGED source", () => {
    expect(isSellerManagedCourier("SELLER_MANAGED")).toBe(true);
    expect(isSellerManagedCourier("INDEPENDENT")).toBe(false);
    expect(isSellerManagedCourier(null)).toBe(false);
    expect(isSellerManagedCourier(undefined)).toBe(false);
  });
});
