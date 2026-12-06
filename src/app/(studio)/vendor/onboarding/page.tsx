import { redirect } from "next/navigation";

import { currentOnboardingStep, onboardingHref } from "@/features/vendors/onboarding";
import { getOnboardingSnapshot } from "@/features/vendors/queries";
import { requireActor } from "@/server/auth/guards";
import { canApplyForVendor } from "@/server/auth/policies";

/**
 * The onboarding entry point holds no content of its own. It reads the seller's real state
 * and sends them to the step they are actually on, which is what makes the flow resumable:
 * closing the tab, signing out, or days passing cannot put them in the wrong place.
 */
export default async function SellerOnboardingIndexPage() {
  const actor = await requireActor("/vendor/onboarding");

  if (actor.role === "ADMIN") {
    redirect("/admin/vendors");
  }

  const vendor = await getOnboardingSnapshot(actor.id);

  if (!vendor) {
    redirect(canApplyForVendor(actor) ? "/vendor/onboarding/company" : "/account?denied=vendor");
  }

  if (vendor.status === "PENDING") {
    redirect("/vendor/onboarding/review");
  }

  if (vendor.status === "APPROVED") {
    redirect(
      vendor.verificationStatus === "APPROVED" ? "/vendor" : "/vendor/onboarding/verification",
    );
  }

  if (vendor.status === "REJECTED" || vendor.status === "SUSPENDED") {
    redirect("/vendor");
  }

  const step = currentOnboardingStep(vendor);
  redirect(step === "review" ? "/vendor/onboarding/review" : onboardingHref(step));
}

export const instant = false;
