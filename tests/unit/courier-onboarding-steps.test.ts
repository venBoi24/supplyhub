import { describe, expect, it } from "vitest";

import {
  COURIER_ONBOARDING_STEPS,
  COURIER_ONBOARDING_STEP_COUNT,
  canOpenCourierStep,
  completedCourierStepCount,
  courierOnboardingHref,
  currentCourierOnboardingStep,
  emptyCourierOnboardingState,
  hasNationalIdCapture,
  isCourierStepComplete,
  stepIndexOf,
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
};

const untouched: CourierOnboardingState = {
  ...emptyCourierOnboardingState(),
  profile: { ...profile },
};

const withAddress: CourierOnboardingState = {
  ...untouched,
  profile: { ...profile, residentialAddress: "1422 Morogoro Road, Ilala" },
};
const withId: CourierOnboardingState = { ...withAddress, documentTypes: ["NATIONAL_ID"] };
const withVehicle: CourierOnboardingState = { ...withId, vehicleCount: 1 };
const withAreas: CourierOnboardingState = { ...withVehicle, serviceAreaCount: 3 };

describe("courier registration step order", () => {
  it("runs account, personal, identity, vehicle, then service areas", () => {
    expect(COURIER_ONBOARDING_STEPS.map((step) => step.id)).toEqual([
      "account",
      "personal",
      "identity",
      "vehicle",
      "service",
    ]);
    expect(COURIER_ONBOARDING_STEP_COUNT).toBe(5);
    expect(stepIndexOf("service")).toBe(4);
    expect(courierOnboardingHref("vehicle")).toBe("/courier/register/vehicle");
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
    expect(currentCourierOnboardingStep(withId)).toBe("vehicle");
    expect(currentCourierOnboardingStep(withVehicle)).toBe("service");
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
    expect(canOpenCourierStep("identity", nobody)).toBe(false);
    expect(canOpenCourierStep("vehicle", nobody)).toBe(false);
    expect(canOpenCourierStep("service", nobody)).toBe(false);
  });

  it("opens the personal page as soon as the account row carries a legal name", () => {
    expect(canOpenCourierStep("personal", untouched)).toBe(true);
    expect(canOpenCourierStep("identity", untouched)).toBe(false);
  });

  it("unlocks the review-only steps once every earlier answer exists", () => {
    expect(canOpenCourierStep("service", withVehicle)).toBe(true);
    expect(canOpenCourierStep("vehicle", withId)).toBe(true);
    expect(canOpenCourierStep("vehicle", withAddress)).toBe(false);
  });

  it("refuses a later step even when its own row exists but an earlier one does not", () => {
    // Guards against a partial write or a hand-edited row: the sequence cannot be entered from
    // the middle, which is what stops a deep link skipping the identity documents.
    const outOfOrder: CourierOnboardingState = {
      ...emptyCourierOnboardingState(),
      profile: { ...profile },
      documentTypes: ["NATIONAL_ID"],
      vehicleCount: 1,
      serviceAreaCount: 2,
    };

    expect(canOpenCourierStep("identity", outOfOrder)).toBe(false);
    expect(canOpenCourierStep("vehicle", outOfOrder)).toBe(false);
    expect(currentCourierOnboardingStep(outOfOrder)).toBe("personal");
  });

  it("keeps a finished step open for correcting an answer", () => {
    expect(canOpenCourierStep("account", withAreas)).toBe(true);
    expect(canOpenCourierStep("identity", withAreas)).toBe(true);
  });
});

describe("hasNationalIdCapture", () => {
  it("accepts a single merged card", () => {
    expect(hasNationalIdCapture(["NATIONAL_ID"])).toBe(true);
  });

  it("accepts both faces of a scanned card", () => {
    expect(hasNationalIdCapture(["NATIONAL_ID_FRONT", "NATIONAL_ID_BACK"])).toBe(true);
  });

  it("refuses one face on its own", () => {
    expect(hasNationalIdCapture([])).toBe(false);
    expect(hasNationalIdCapture(["NATIONAL_ID_FRONT"])).toBe(false);
    expect(hasNationalIdCapture(["DRIVING_LICENCE"])).toBe(false);
  });

  it("is what makes the identity step complete", () => {
    expect(
      isCourierStepComplete("identity", { ...untouched, documentTypes: ["NATIONAL_ID"] }),
    ).toBe(true);
  });
});
