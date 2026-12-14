import { describe, expect, it } from "vitest";

import { emptyCourierOnboardingState } from "@/features/delivery/courier-onboarding";
import { courierPresentationSteps } from "@/features/delivery/courier-presentation";

function statuses(active: Parameters<typeof courierPresentationSteps>[1]) {
  return Object.fromEntries(
    courierPresentationSteps(emptyCourierOnboardingState(), active).map((step) => [
      step.key,
      step.status,
    ]),
  );
}

describe("courier application presentation steps", () => {
  it("keeps the licence pending until the applicant picks a vehicle type", () => {
    expect(statuses("account")).toEqual({
      personal: "current",
      identity: "pending",
      licence: "pending",
      vehicle: "pending",
      documents: "pending",
      review: "pending",
    });
  });

  it("does not count any step as done on a fresh application", () => {
    const done = courierPresentationSteps(emptyCourierOnboardingState(), "account").filter(
      (step) => step.status === "done",
    );
    expect(done).toEqual([]);
  });
});
