/**
 * The one answer to "may my shop sell right now", in the words a seller uses.
 *
 * `verificationPhaseOf()` in `verification.ts` is what the approval gate and the admin screens read; this
 * is only the studio's rendering of the same two columns, so a lamp in the sidebar and a card on the
 * dashboard can never disagree with the gate that actually decides trading rights. Nothing here grants
 * anything — the server still re-checks on every write.
 */
import type { VendorDecisionState } from "./verification";
import { canPublishProducts, needsResubmission, verificationPhaseOf } from "./verification";

export type StudioShopState =
  | "open"
  | "review"
  | "resubmission"
  | "awaitingVerification"
  | "onboarding"
  | "rejected"
  | "suspended";

export interface StudioShopStatus {
  state: StudioShopState;
  /** `studio.shopState.<state>` — the label the lamp, the badge and the dashboard card all read. */
  labelKey: string;
  /** `studio.shopStateBody.<state>` — one line saying what happens next, not how the system is built. */
  bodyKey: string;
  /** Where the seller goes to change this. Null when there is nothing to act on. */
  href: string | null;
  tone: "success" | "info" | "warning" | "danger";
}

const STATES: Record<StudioShopState, Omit<StudioShopStatus, "state">> = {
  open: {
    labelKey: "studio.shopState.open",
    bodyKey: "studio.shopStateBody.open",
    href: null,
    tone: "success",
  },
  review: {
    labelKey: "studio.shopState.review",
    bodyKey: "studio.shopStateBody.review",
    href: "/vendor/onboarding/review",
    tone: "info",
  },
  resubmission: {
    labelKey: "studio.shopState.resubmission",
    bodyKey: "studio.shopStateBody.resubmission",
    href: "/vendor/onboarding/verification",
    tone: "warning",
  },
  awaitingVerification: {
    labelKey: "studio.shopState.awaitingVerification",
    bodyKey: "studio.shopStateBody.awaitingVerification",
    href: "/vendor/onboarding/verification",
    tone: "warning",
  },
  onboarding: {
    labelKey: "studio.shopState.onboarding",
    bodyKey: "studio.shopStateBody.onboarding",
    href: "/vendor/onboarding",
    tone: "info",
  },
  rejected: {
    labelKey: "studio.shopState.rejected",
    bodyKey: "studio.shopStateBody.rejected",
    href: "/vendor?appeal=1#appeal",
    tone: "danger",
  },
  suspended: {
    labelKey: "studio.shopState.suspended",
    bodyKey: "studio.shopStateBody.suspended",
    href: "/vendor/settings",
    tone: "danger",
  },
};

export function studioShopStatus(vendor: VendorDecisionState): StudioShopStatus {
  let state: StudioShopState;

  if (vendor.status === "SUSPENDED") state = "suspended";
  else if (vendor.status === "REJECTED") state = "rejected";
  else if (vendor.status === "ONBOARDING") state = "onboarding";
  else if (canPublishProducts(vendor)) state = "open";
  else if (needsResubmission(vendor)) state = "resubmission";
  else if (vendor.status === "APPROVED") state = "awaitingVerification";
  else state = verificationPhaseOf(vendor) === "REJECTED" ? "rejected" : "review";

  return { state, ...STATES[state] };
}
