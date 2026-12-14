import { describe, expect, it } from "vitest";

import {
  COURIER_ONBOARDING_STEPS,
  COURIER_ONBOARDING_STEP_COUNT,
  canOpenCourierStep,
  completedCourierStepCount,
  courierOnboardingHref,
  currentCourierOnboardingStep,
  emptyCourierOnboardingState,
  hasVerificationDocuments,
  isCourierStepComplete,
  isCourierVerificationComplete,
  requiredDocumentSlotStates,
  stepIndexOf,
  toRegistrationOwnerType,
  toRegistrationVehicleType,
  type CourierOnboardingState,
} from "@/features/delivery/courier-onboarding";

/**
 * The "no skipping steps" rule for courier registration, tested the way the seller sequence is
 * tested: these functions are pure, and every page guard calls them with facts read out of the
 * database. Where an applicant lands after a refresh is decided here, so it has to be correct
 * without a browser, a session, or a running server.
 */

const profile = {
  legalName: "Synthetic Test Courier",
  residentialAddress: null,
  region: "Dar es Salaam",
  district: "Ilala",
  nationalIdNumber: null,
  licenceNumber: null,
  licenceClass: null,
};

const untouched: CourierOnboardingState = {
  ...emptyCourierOnboardingState(),
  profile: { ...profile },
};

const withAddress: CourierOnboardingState = {
  ...untouched,
  profile: { ...profile, residentialAddress: "1422 Morogoro Road, Ilala" },
};

const IDENTITY_AND_VEHICLE_DOCS = [
  "NATIONAL_ID_FRONT",
  "NATIONAL_ID_BACK",
  "SELFIE",
  "VEHICLE_PHOTO",
  "VEHICLE_REGISTRATION",
];

const bicycle = {
  type: "BICYCLE",
  make: "Raleigh",
  model: "Ashby",
  plateNumber: "TZ-B123",
  ownerType: "SELF",
  ownerName: null,
};

/** Personal answers in and the whole non-motorised pack captured: the verification step is done. */
const withVerification: CourierOnboardingState = {
  ...withAddress,
  documentTypes: IDENTITY_AND_VEHICLE_DOCS,
  vehicle: { ...bicycle },
  vehicleCount: 1,
};
const withAreas: CourierOnboardingState = { ...withVerification, serviceAreaCount: 3 };

describe("courier registration step order", () => {
  it("runs account, personal, one consolidated verification step, then service areas", () => {
    expect(COURIER_ONBOARDING_STEPS.map((step) => step.id)).toEqual([
      "account",
      "personal",
      "verification",
      "service",
    ]);
    expect(COURIER_ONBOARDING_STEP_COUNT).toBe(4);
    expect(stepIndexOf("service")).toBe(3);
    expect(courierOnboardingHref("verification")).toBe("/courier/register/verification");
    expect(courierOnboardingHref("review")).toBe("/courier/register/review");
  });

  it("names each step for the stepper", () => {
    expect(COURIER_ONBOARDING_STEPS.every((step) => step.labelKey.includes(".steps."))).toBe(true);
  });

  it("sends an applicant with only an account to the personal page", () => {
    expect(currentCourierOnboardingStep(untouched)).toBe("personal");
    expect(completedCourierStepCount(untouched)).toBe(1);
  });

  it("advances one step at a time as each row is written", () => {
    expect(currentCourierOnboardingStep(withAddress)).toBe("verification");
    expect(currentCourierOnboardingStep(withVerification)).toBe("service");
    expect(currentCourierOnboardingStep(withAreas)).toBe("review");
    expect(completedCourierStepCount(withAreas)).toBe(COURIER_ONBOARDING_STEP_COUNT);
  });

  it("sends someone with nothing saved back to the account page", () => {
    const nobody: CourierOnboardingState = emptyCourierOnboardingState();

    expect(currentCourierOnboardingStep(nobody)).toBe("account");
    expect(isCourierStepComplete("account", nobody)).toBe(false);
  });
});

describe("canOpenCourierStep", () => {
  it("only ever allows the account page when nothing else is finished", () => {
    const nobody: CourierOnboardingState = emptyCourierOnboardingState();

    expect(canOpenCourierStep("account", nobody)).toBe(true);
    expect(canOpenCourierStep("personal", nobody)).toBe(false);
    expect(canOpenCourierStep("verification", nobody)).toBe(false);
    expect(canOpenCourierStep("service", nobody)).toBe(false);
  });

  it("opens the personal page as soon as the account row carries a legal name", () => {
    expect(canOpenCourierStep("personal", untouched)).toBe(true);
    expect(canOpenCourierStep("verification", untouched)).toBe(false);
  });

  it("unlocks the service page once the verification step is genuinely filled", () => {
    expect(canOpenCourierStep("service", withVerification)).toBe(true);
    expect(canOpenCourierStep("verification", withAddress)).toBe(true);
  });

  it("refuses a later step even when its own row exists but an earlier one does not", () => {
    // Guards against a partial write or a hand-edited row: the sequence cannot be entered from
    // the middle, which is what stops a deep link skipping the address step.
    const outOfOrder: CourierOnboardingState = {
      ...emptyCourierOnboardingState(),
      profile: { ...profile },
      documentTypes: IDENTITY_AND_VEHICLE_DOCS,
      vehicle: { ...bicycle },
      vehicleCount: 1,
      serviceAreaCount: 2,
    };

    expect(canOpenCourierStep("verification", outOfOrder)).toBe(false);
    expect(canOpenCourierStep("service", outOfOrder)).toBe(false);
    expect(currentCourierOnboardingStep(outOfOrder)).toBe("personal");
  });

  it("keeps a finished step open for correcting an answer", () => {
    expect(canOpenCourierStep("account", withAreas)).toBe(true);
    expect(canOpenCourierStep("verification", withAreas)).toBe(true);
  });
});

describe("hasVerificationDocuments", () => {
  it("lets a legacy single card image stand in for both faces", () => {
    expect(
      hasVerificationDocuments(
        ["NATIONAL_ID", "SELFIE", "VEHICLE_PHOTO", "VEHICLE_REGISTRATION"],
        "BICYCLE",
        "SELF",
      ),
    ).toBe(true);
    expect(
      hasVerificationDocuments(
        ["NATIONAL_ID_FRONT", "SELFIE", "VEHICLE_PHOTO", "VEHICLE_REGISTRATION"],
        "BICYCLE",
        "SELF",
      ),
    ).toBe(false);
  });
});

describe("the consolidated verification step", () => {
  it("completes with identity, selfie, vehicle documents and a self-owned bicycle", () => {
    expect(isCourierVerificationComplete(withVerification)).toBe(true);
    expect(isCourierStepComplete("verification", withVerification)).toBe(true);
  });

  it("no longer lets the step finish without the selfie the approval gate demands", () => {
    // The old identity step completed on the card alone, so an applicant could reach review and
    // then find the administrator could never approve them.
    const cardOnly: CourierOnboardingState = {
      ...withVerification,
      documentTypes: ["NATIONAL_ID_FRONT", "NATIONAL_ID_BACK"],
    };
    expect(isCourierStepComplete("verification", cardOnly)).toBe(false);
    expect(currentCourierOnboardingStep(cardOnly)).toBe("verification");
  });

  it("demands the licence document and both licence answers for a motorised vehicle", () => {
    const motorcycle: CourierOnboardingState = {
      ...withVerification,
      vehicle: { ...bicycle, type: "MOTORCYCLE" },
    };
    expect(isCourierStepComplete("verification", motorcycle)).toBe(false);

    const withLicenceDoc: CourierOnboardingState = {
      ...motorcycle,
      documentTypes: [...IDENTITY_AND_VEHICLE_DOCS, "DRIVING_LICENCE"],
    };
    expect(isCourierStepComplete("verification", withLicenceDoc)).toBe(false);

    const complete: CourierOnboardingState = {
      ...withLicenceDoc,
      profile: { ...withLicenceDoc.profile!, licenceNumber: "TZ-88991", licenceClass: "A" },
    };
    expect(isCourierStepComplete("verification", complete)).toBe(true);
  });

  it("demands the owner's name and the authorization letter only when the vehicle is borrowed", () => {
    for (const ownerType of ["OTHER_PERSON", "OTHER_COMPANY"] as const) {
      const borrowed: CourierOnboardingState = {
        ...withVerification,
        vehicle: { ...bicycle, ownerType },
      };
      expect(isCourierStepComplete("verification", borrowed)).toBe(false);

      const named: CourierOnboardingState = {
        ...borrowed,
        vehicle: { ...borrowed.vehicle!, ownerName: "Amina Juma" },
      };
      expect(isCourierStepComplete("verification", named)).toBe(false);

      const authorised: CourierOnboardingState = {
        ...named,
        documentTypes: [...named.documentTypes, "VEHICLE_AUTHORIZATION"],
      };
      expect(isCourierStepComplete("verification", authorised)).toBe(true);
    }

    const selfOwned: CourierOnboardingState = {
      ...withVerification,
      documentTypes: [...IDENTITY_AND_VEHICLE_DOCS, "VEHICLE_AUTHORIZATION"],
    };
    expect(isCourierStepComplete("verification", selfOwned)).toBe(true);
  });

  it("keeps a legacy vehicle row with no stated owner from self-completing", () => {
    const unstatedOwner: CourierOnboardingState = {
      ...withVerification,
      vehicle: { ...bicycle, ownerType: null },
    };
    expect(isCourierStepComplete("verification", unstatedOwner)).toBe(false);
    expect(currentCourierOnboardingStep(unstatedOwner)).toBe("verification");
  });

  it("requires the vehicle row itself and every mandatory text answer", () => {
    const bareVehicleRow: CourierOnboardingState = {
      ...withVerification,
      vehicle: null,
      vehicleCount: 1,
    };
    expect(isCourierStepComplete("verification", bareVehicleRow)).toBe(false);

    const blankPlate: CourierOnboardingState = {
      ...withVerification,
      vehicle: { ...bicycle, plateNumber: "  " },
    };
    expect(isCourierStepComplete("verification", blankPlate)).toBe(false);
    expect(canOpenCourierStep("service", blankPlate)).toBe(false);
  });

  it("treats an unrecognised vehicle or owner string as unset, never as a guess", () => {
    expect(toRegistrationVehicleType("HOVERCRAFT")).toBeNull();
    expect(toRegistrationVehicleType(null)).toBeNull();
    expect(toRegistrationVehicleType("CAR")).toBe("CAR");
    expect(toRegistrationOwnerType("AUNT")).toBeNull();
    expect(toRegistrationOwnerType("SELF")).toBe("SELF");
  });
});

describe("the deferred selfie", () => {
  /** The selfie slot is deliberately skipped; every other capture and answer is unchanged. */
  const skipped: CourierOnboardingState = {
    ...withVerification,
    documentTypes: IDENTITY_AND_VEHICLE_DOCS.filter((type) => type !== "SELFIE"),
    verificationSkipped: true,
  };

  it("completes the step without the selfie and moves on to review", () => {
    expect(isCourierVerificationComplete(skipped)).toBe(true);
    expect(currentCourierOnboardingStep({ ...skipped, serviceAreaCount: 2 })).toBe("review");
  });

  it("waives only the selfie slot, never the card or vehicle captures", () => {
    const noVehicleDocs: CourierOnboardingState = {
      ...skipped,
      documentTypes: ["NATIONAL_ID_FRONT", "NATIONAL_ID_BACK"],
    };
    expect(isCourierStepComplete("verification", noVehicleDocs)).toBe(false);
    expect(currentCourierOnboardingStep(noVehicleDocs)).toBe("verification");
  });

  it("does nothing until the skip is actually recorded", () => {
    const unflagged: CourierOnboardingState = { ...skipped, verificationSkipped: false };
    expect(isCourierStepComplete("verification", unflagged)).toBe(false);
  });

  it("still accepts a selfie that landed after the skip was recorded", () => {
    expect(
      isCourierVerificationComplete({ ...skipped, documentTypes: IDENTITY_AND_VEHICLE_DOCS }),
    ).toBe(true);
  });
});

describe("the seller-managed verification step", () => {
  const sellerManaged = (state: CourierOnboardingState): CourierOnboardingState => ({
    ...state,
    registrationSource: "SELLER_MANAGED",
  });

  it("completes on the NIDA card and a live selfie alone", () => {
    const bare: CourierOnboardingState = sellerManaged({
      ...withAddress,
      documentTypes: ["NATIONAL_ID_FRONT", "NATIONAL_ID_BACK", "SELFIE"],
    });
    expect(isCourierVerificationComplete(bare)).toBe(true);
    expect(isCourierStepComplete("verification", bare)).toBe(true);
  });

  it("accepts the legacy single card image as the NIDA document", () => {
    const legacy: CourierOnboardingState = sellerManaged({
      ...withAddress,
      documentTypes: ["NATIONAL_ID", "SELFIE"],
    });
    expect(isCourierVerificationComplete(legacy)).toBe(true);
  });

  it("still demands both identity items", () => {
    const noSelfie: CourierOnboardingState = sellerManaged({
      ...withAddress,
      documentTypes: ["NATIONAL_ID_FRONT", "NATIONAL_ID_BACK"],
    });
    expect(isCourierVerificationComplete(noSelfie)).toBe(false);

    const oneFace: CourierOnboardingState = sellerManaged({
      ...withAddress,
      documentTypes: ["NATIONAL_ID_FRONT", "SELFIE"],
    });
    expect(isCourierVerificationComplete(oneFace)).toBe(false);
  });

  it("asks nothing about vehicles, ownership or a driving licence", () => {
    // Not even the vehicle row existing or not may matter: the two vetting items are the step.
    const noVehicleNoLicence: CourierOnboardingState = sellerManaged({
      ...withAddress,
      documentTypes: ["NATIONAL_ID_FRONT", "NATIONAL_ID_BACK", "SELFIE"],
      vehicle: null,
      vehicleCount: 0,
    });
    expect(isCourierVerificationComplete(noVehicleNoLicence)).toBe(true);

    const borrowedTruck: CourierOnboardingState = sellerManaged({
      ...withAddress,
      documentTypes: ["NATIONAL_ID_FRONT", "NATIONAL_ID_BACK", "SELFIE"],
      vehicle: {
        type: "TRUCK",
        make: "",
        model: "",
        plateNumber: "",
        ownerType: "OTHER_COMPANY",
        ownerName: null,
      },
      vehicleCount: 1,
    });
    expect(isCourierVerificationComplete(borrowedTruck)).toBe(true);
  });

  it("hands the source through hasVerificationDocuments and keeps the default independent", () => {
    expect(
      hasVerificationDocuments(
        ["NATIONAL_ID_FRONT", "NATIONAL_ID_BACK", "SELFIE"],
        null,
        null,
        "SELLER_MANAGED",
      ),
    ).toBe(true);
    expect(
      hasVerificationDocuments(["NATIONAL_ID_FRONT", "NATIONAL_ID_BACK", "SELFIE"], null, null),
    ).toBe(false);
  });

  it("leaves the independent route's demands untouched when the source is INDEPENDENT", () => {
    const independent: CourierOnboardingState = {
      ...withVerification,
      registrationSource: "INDEPENDENT",
    };
    expect(isCourierVerificationComplete(independent)).toBe(true);

    const independentNoVehicleDocs: CourierOnboardingState = {
      ...independent,
      documentTypes: ["NATIONAL_ID_FRONT", "NATIONAL_ID_BACK", "SELFIE"],
    };
    expect(isCourierVerificationComplete(independentNoVehicleDocs)).toBe(false);
  });
});

describe("requiredDocumentSlotStates", () => {
  const approvedSlots = (types: string[]) => types.map((type) => ({ type, status: "APPROVED" }));

  it("satisfies each required slot once a usable capture is on file", () => {
    const slots = requiredDocumentSlotStates({
      documents: approvedSlots(IDENTITY_AND_VEHICLE_DOCS),
      vehicleType: "BICYCLE",
      ownerType: "SELF",
      registrationSource: "INDEPENDENT",
    });

    expect(slots.every((slot) => slot.satisfied)).toBe(true);
    expect(slots.map((slot) => slot.type)).toContain("VEHICLE_REGISTRATION");
  });

  it("lets a legacy single National ID stand for both card faces", () => {
    const slots = requiredDocumentSlotStates({
      documents: approvedSlots(["NATIONAL_ID", "SELFIE"]),
      vehicleType: "BICYCLE",
      ownerType: "SELF",
      registrationSource: "SELLER_MANAGED",
    });

    expect(slots.map((slot) => [slot.type, slot.status, slot.satisfied])).toEqual([
      ["NATIONAL_ID_FRONT", "APPROVED", true],
      ["NATIONAL_ID_BACK", "APPROVED", true],
      ["SELFIE", "APPROVED", true],
    ]);
  });

  it("marks a slot whose newest capture was refused as not satisfied", () => {
    const slots = requiredDocumentSlotStates({
      documents: [
        { type: "NATIONAL_ID_FRONT", status: "APPROVED" },
        { type: "NATIONAL_ID_FRONT", status: "REJECTED" },
        { type: "NATIONAL_ID_BACK", status: "APPROVED" },
        { type: "SELFIE", status: "APPROVED" },
      ],
      vehicleType: "BICYCLE",
      ownerType: "SELF",
      registrationSource: "SELLER_MANAGED",
    });

    expect(slots.find((slot) => slot.type === "NATIONAL_ID_FRONT")).toEqual({
      type: "NATIONAL_ID_FRONT",
      status: "REJECTED",
      deferred: false,
      satisfied: false,
    });
    expect(slots.find((slot) => slot.type === "NATIONAL_ID_BACK")?.satisfied).toBe(true);
  });

  it("accepts a replacement capture newer than a refusal", () => {
    const slots = requiredDocumentSlotStates({
      documents: [
        { type: "SELFIE", status: "REJECTED" },
        { type: "SELFIE", status: "PENDING" },
      ],
      vehicleType: "BICYCLE",
      ownerType: "SELF",
      registrationSource: "SELLER_MANAGED",
    });

    expect(slots.find((slot) => slot.type === "SELFIE")).toEqual({
      type: "SELFIE",
      status: "PENDING",
      deferred: false,
      satisfied: true,
    });
  });

  it("reports a deferred live selfie as satisfied but never invents a capture", () => {
    const deferred = requiredDocumentSlotStates({
      documents: approvedSlots(["NATIONAL_ID"]),
      vehicleType: "BICYCLE",
      ownerType: "SELF",
      selfieSkipped: true,
    });
    const missing = requiredDocumentSlotStates({
      documents: approvedSlots(["NATIONAL_ID"]),
      vehicleType: "BICYCLE",
      ownerType: "SELF",
    });

    expect(deferred.find((slot) => slot.type === "SELFIE")).toEqual({
      type: "SELFIE",
      status: null,
      deferred: true,
      satisfied: true,
    });
    expect(missing.find((slot) => slot.type === "SELFIE")).toEqual({
      type: "SELFIE",
      status: null,
      deferred: false,
      satisfied: false,
    });
  });

  it("keeps seller-managed slots to the NIDA card and selfie only", () => {
    const slots = requiredDocumentSlotStates({
      documents: [],
      vehicleType: "TRUCK",
      ownerType: "OTHER_COMPANY",
      registrationSource: "SELLER_MANAGED",
    });

    expect(slots.map((slot) => slot.type)).toEqual([
      "NATIONAL_ID_FRONT",
      "NATIONAL_ID_BACK",
      "SELFIE",
    ]);
    expect(slots.every((slot) => !slot.satisfied)).toBe(true);
  });
});
