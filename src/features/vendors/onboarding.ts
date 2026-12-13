/**
 * Seller onboarding is a five-page sequence: create account, company details, shop details,
 * verification. The account page lives with the rest of the application under `/vendor/register`,
 * so the progress bar reads the same from the first screen; this module owns the steps and the
 * rules that follow it.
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

/**
 * The company step's limits, in one place. The Zod schema at the server boundary and the HTML
 * attributes on the form both read these numbers, so a browser that blocks a 101-character company
 * name and a server that rejects one cannot drift apart, and the hint text a seller reads is the
 * rule that actually runs.
 */
export const COMPANY_STEP_LIMITS = {
  companyName: { min: 2, max: 100 },
  businessTypeOther: { max: 80 },
  businessDescription: { min: 2, max: 2000 },
  additionalDetails: { max: 2000 },
  departments: { min: 1, max: 20 },
} as const;

/**
 * The shop step's limits, same rule as above: one object feeds the Zod schemas and the HTML
 * attributes. The phone field is the one that used to drift — the form allowed 40 characters
 * while the server refused more than 24, so a long number typed with spaces failed on submit.
 */
export const SHOP_STEP_LIMITS = {
  shopName: { min: 2, max: 100 },
  shopSlug: { min: 3, max: 64 },
  shopPhone: { min: 7, max: 24 },
  shopDescription: { min: 20, max: 1000 },
  address: { max: 500 },
} as const;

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

/**
 * Step one of the seller application is the account itself, so it has a page of its own the way a
 * courier's does, and the stepper can name it. Nothing here gates on it: an account either exists,
 * or the server-side guards send the visitor to sign in.
 */
export const SELLER_ACCOUNT_STEP_HREF = "/vendor/register/account";

/** The state of an applicant who has not saved anything yet, which is everyone on step one. */
export function emptyOnboardingState(): OnboardingState {
  return {
    companyCompletedAt: null,
    shopCompletedAt: null,
    verificationSubmittedAt: null,
  };
}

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
