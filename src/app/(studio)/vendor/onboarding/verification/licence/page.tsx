import type { Metadata } from "next";
import { Suspense } from "react";

import {
  VerificationStepSkeleton,
  VerificationStepView,
} from "@/components/vendor/verification-step-view";
import { searchParamValue } from "@/features/admin/filters";
import { getServerI18n } from "@/i18n/server";
import { requireVerificationStepAccess } from "@/server/auth/guards";

/**
 * Capture two of step four: the business licence.
 *
 * The page is refused until the card is on file, which is the same order the progress bar counts and
 * the reviewer reads. A seller who genuinely has neither finds the card page waiting for them rather
 * than a licence form they cannot finish.
 */
export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("studio.onboarding.stepTitles.licence"),
    description: t("studio.onboarding.verificationIntro"),
    robots: { index: false, follow: false },
  };
}

export default function OnboardingVerificationLicencePage({
  searchParams,
}: PageProps<"/vendor/onboarding/verification/licence">) {
  return (
    <Suspense fallback={<VerificationStepSkeleton />}>
      <LicenceContent searchParams={searchParams} />
    </Suspense>
  );
}

async function LicenceContent({
  searchParams,
}: {
  searchParams: PageProps<"/vendor/onboarding/verification/licence">["searchParams"];
}) {
  const query = await searchParams;
  const access = await requireVerificationStepAccess("licence");

  return (
    <VerificationStepView
      step="licence"
      access={access}
      token={searchParamValue(query.handoff)}
      queryState={searchParamValue(query.handoffState)}
    />
  );
}

/** The whole step depends on the seller's own rows, so there is no static shell to promise here. */
export const instant = false;
