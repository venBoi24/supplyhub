/**
 * Seller onboarding is a four-step sequence: create account, company details, shop
 * details, verification. The account step is the existing sign-up form; this module owns
 * the three steps that follow it.
 *
 * Everything here is framework-free and derived from persisted columns only, so a seller
 * who closes the tab mid-flow lands back on the same step when they return, and the
 * "no skipping steps" rule can be enforced on the server instead of in the client.
 */

export const BUSINESS_TYPES = [
  "Manufacturer",
  "Wholesaler",
  "Retailer",
  "Distributor",
  "Importer",
  "Exporter",
  "Service Provider",
  "Other",
] as const;

export type BusinessType = (typeof BUSINESS_TYPES)[number];

export type OnboardingStep = "company" | "shop" | "verification";

/** Ordered, and used for progress: step index + 1 of SELLER_ONBOARDING_STEP_COUNT. */
export const SELLER_ONBOARDING_STEPS = [
  {
    id: "company",
    href: "/vendor/onboarding/company",
    labelKey: "studio.onboarding.steps.company",
  },
  {
    id: "shop",
    href: "/vendor/onboarding/shop",
    labelKey: "studio.onboarding.steps.shop",
  },
  {
    id: "verification",
    href: "/vendor/onboarding/verification",
    labelKey: "studio.onboarding.steps.verification",
  },
] as const satisfies readonly { id: OnboardingStep; href: string; labelKey: string }[];

export const SELLER_ONBOARDING_STEP_COUNT = SELLER_ONBOARDING_STEPS.length;

export function onboardingHref(step: OnboardingStep): string {
  return SELLER_ONBOARDING_STEPS.find((entry) => entry.id === step)?.href ?? "/vendor/onboarding";
}

export function stepIndexOf(step: OnboardingStep): number {
  const index = SELLER_ONBOARDING_STEPS.findIndex((entry) => entry.id === step);
  return index === -1 ? 0 : index;
}

/** The three timestamps the flow is built on. Null means "this step is not finished". */
export interface OnboardingState {
  companyCompletedAt: Date | null;
  shopCompletedAt: Date | null;
  verificationSubmittedAt: Date | null;
}

export function isStepComplete(step: OnboardingStep, state: OnboardingState): boolean {
  if (step === "company") return state.companyCompletedAt !== null;
  if (step === "shop") return state.shopCompletedAt !== null;
  return state.verificationSubmittedAt !== null;
}

/**
 * A step may only be opened when every earlier step is finished. The first step has no
 * prerequisite, so a brand-new seller can always start.
 */
export function canOpenStep(step: OnboardingStep, state: OnboardingState): boolean {
  const index = stepIndexOf(step);
  if (index === 0) return true;

  return SELLER_ONBOARDING_STEPS.slice(0, index).every((entry) => isStepComplete(entry.id, state));
}

/** The step to show next, or `"review"` once everything has been submitted. */
export function currentOnboardingStep(state: OnboardingState): OnboardingStep | "review" {
  for (const entry of SELLER_ONBOARDING_STEPS) {
    if (!isStepComplete(entry.id, state)) return entry.id;
  }

  return "review";
}

export function completedStepCount(state: OnboardingState): number {
  return SELLER_ONBOARDING_STEPS.filter((entry) => isStepComplete(entry.id, state)).length;
}

/**
 * A public handle is needed the moment the vendor row exists, because every route, badge
 * and copy string in the studio reads `vendor.slug`. The shop step lets the owner replace
 * it; this only guarantees the row is addressable in between.
 */
export function slugifyCompanyName(value: string): string {
  const slug = value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");

  return slug.length >= 3 ? slug : "studio";
}
