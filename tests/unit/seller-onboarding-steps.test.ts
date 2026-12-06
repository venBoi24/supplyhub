import { describe, expect, it } from "vitest";

import {
  BUSINESS_TYPES,
  SELLER_ONBOARDING_STEPS,
  SELLER_ONBOARDING_STEP_COUNT,
  canOpenStep,
  completedStepCount,
  currentOnboardingStep,
  isStepComplete,
  onboardingHref,
  slugifyCompanyName,
  stepIndexOf,
  type OnboardingState,
} from "@/features/vendors/onboarding";

/**
 * The whole "no skipping steps" rule lives in these pure functions, and the server guard
 * calls them with timestamps read straight out of the database. If a seller closes the tab
 * halfway through, the same functions decide where they land when they come back.
 */

const untouched: OnboardingState = {
  companyCompletedAt: null,
  shopCompletedAt: null,
  verificationSubmittedAt: null,
};

const withCompany: OnboardingState = { ...untouched, companyCompletedAt: new Date("2026-12-01") };
const withShop: OnboardingState = { ...withCompany, shopCompletedAt: new Date("2026-12-02") };
const submitted: OnboardingState = {
  ...withShop,
  verificationSubmittedAt: new Date("2026-12-03"),
};

describe("seller onboarding step order", () => {
  it("runs company, then shop, then verification", () => {
    expect(SELLER_ONBOARDING_STEPS.map((step) => step.id)).toEqual([
      "company",
      "shop",
      "verification",
    ]);
    expect(SELLER_ONBOARDING_STEP_COUNT).toBe(3);
    expect(stepIndexOf("verification")).toBe(2);
    expect(onboardingHref("shop")).toBe("/vendor/onboarding/shop");
  });

  it("sends a brand-new seller to the company step", () => {
    expect(currentOnboardingStep(untouched)).toBe("company");
    expect(completedStepCount(untouched)).toBe(0);
  });

  it("advances one step at a time as each timestamp is written", () => {
    expect(currentOnboardingStep(withCompany)).toBe("shop");
    expect(currentOnboardingStep(withShop)).toBe("verification");
    expect(currentOnboardingStep(submitted)).toBe("review");
    expect(completedStepCount(submitted)).toBe(SELLER_ONBOARDING_STEP_COUNT);
  });
});

describe("canOpenStep", () => {
  it("only ever allows the first step when nothing is finished", () => {
    expect(canOpenStep("company", untouched)).toBe(true);
    expect(canOpenStep("shop", untouched)).toBe(false);
    expect(canOpenStep("verification", untouched)).toBe(false);
  });

  it("unlocks verification only after company and shop are both saved", () => {
    expect(canOpenStep("verification", withCompany)).toBe(false);
    expect(canOpenStep("verification", withShop)).toBe(true);
  });

  it("refuses a later step even when its own timestamp exists but an earlier one does not", () => {
    // Guards against a partial write or a hand-edited row: the sequence cannot be entered
    // from the middle.
    const outOfOrder: OnboardingState = {
      companyCompletedAt: null,
      shopCompletedAt: new Date("2026-12-02"),
      verificationSubmittedAt: new Date("2026-12-03"),
    };

    expect(canOpenStep("shop", outOfOrder)).toBe(false);
    expect(canOpenStep("verification", outOfOrder)).toBe(false);
    expect(currentOnboardingStep(outOfOrder)).toBe("company");
  });

  it("keeps a finished step open for editing", () => {
    expect(isStepComplete("company", submitted)).toBe(true);
    expect(canOpenStep("company", submitted)).toBe(true);
  });
});

describe("slugifyCompanyName", () => {
  it("lowercases and dashes a normal name", () => {
    expect(slugifyCompanyName("Mama Ntilie Foods")).toBe("mama-ntilie-foods");
  });

  it("strips accents, punctuation and repeated separators", () => {
    expect(slugifyCompanyName("Épicerie  & Café  Express!!")).toBe("epicerie-cafe-express");
  });

  it("falls back when the result is not a usable handle", () => {
    expect(slugifyCompanyName("   ")).toBe("studio");
    expect(slugifyCompanyName("ab")).toBe("studio");
    expect(slugifyCompanyName("😀😀😀")).toBe("studio");
  });

  it("stays inside the column limit and never ends on a dash", () => {
    const slug = slugifyCompanyName(`x${"y".repeat(60)}z`);

    expect(slug.length).toBeLessThanOrEqual(48);
    expect(slug).not.toMatch(/-$/);
  });
});

describe("BUSINESS_TYPES", () => {
  it("offers a fixed list with an escape hatch", () => {
    expect(BUSINESS_TYPES).toContain("Other");
    expect(new Set(BUSINESS_TYPES).size).toBe(BUSINESS_TYPES.length);
  });
});
