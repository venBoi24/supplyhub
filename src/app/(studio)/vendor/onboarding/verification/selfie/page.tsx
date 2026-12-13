import type { Metadata } from "next";
import { Suspense } from "react";

import {
  VerificationStepSkeleton,
  VerificationStepView,
} from "@/components/vendor/verification-step-view";
import { searchParamValue } from "@/features/admin/filters";
import { VERIFICATION_HANDOFF_PATH } from "@/features/vendors/verification";
import { getServerI18n } from "@/i18n/server";
import { requireVerificationStepAccess } from "@/server/auth/guards";

/**
 * Capture three of step four: the face photo, and the device that is allowed to take it.
 *
 * This page is also where a scanned handoff code lands, because the code exists to move exactly this
 * one capture onto a phone. A signed-out phone that walks away from a desk with a QR in its camera has
 * nothing but `?handoff=` to identify itself, so the token has to survive the sign-in redirect — which
 * is why `returnTo` is rebuilt with it here instead of left as the bare step path.
 */
export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("studio.onboarding.stepTitles.selfie"),
    description: t("studio.onboarding.verificationIntro"),
    robots: { index: false, follow: false },
  };
}

export default function OnboardingVerificationSelfiePage({
  searchParams,
}: PageProps<"/vendor/onboarding/verification/selfie">) {
  return (
    <Suspense fallback={<VerificationStepSkeleton />}>
      <SelfieContent searchParams={searchParams} />
    </Suspense>
  );
}

async function SelfieContent({
  searchParams,
}: {
  searchParams: PageProps<"/vendor/onboarding/verification/selfie">["searchParams"];
}) {
  const query = await searchParams;
  const token = searchParamValue(query.handoff);
  const access = await requireVerificationStepAccess(
    "selfie",
    token ? `${VERIFICATION_HANDOFF_PATH}?handoff=${encodeURIComponent(token)}` : undefined,
  );

  return (
    <VerificationStepView
      step="selfie"
      access={access}
      token={token}
      queryState={searchParamValue(query.handoffState)}
    />
  );
}

/** The whole step depends on the seller's own rows, so there is no static shell to promise here. */
export const instant = false;
