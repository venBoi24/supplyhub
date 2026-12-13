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
 * The end of step four: the pack as an administrator is about to see it, and the consent that sends it.
 *
 * Nothing is uploaded here. The screen exists so the seller can read back what they sent and say, on
 * purpose, that it is theirs — which is why it is a page rather than a panel that appears once a
 * checkbox is ticked, and why every answer on it comes from the stored rows.
 */
export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("studio.onboarding.summaryTitle"),
    description: t("studio.onboarding.verificationIntro"),
    robots: { index: false, follow: false },
  };
}

export default function OnboardingVerificationSummaryPage({
  searchParams,
}: PageProps<"/vendor/onboarding/verification/summary">) {
  return (
    <Suspense fallback={<VerificationStepSkeleton />}>
      <SummaryContent searchParams={searchParams} />
    </Suspense>
  );
}

async function SummaryContent({
  searchParams,
}: {
  searchParams: PageProps<"/vendor/onboarding/verification/summary">["searchParams"];
}) {
  const query = await searchParams;
  const access = await requireVerificationStepAccess("summary");

  return (
    <VerificationStepView
      step="summary"
      access={access}
      token={searchParamValue(query.handoff)}
      queryState={searchParamValue(query.handoffState)}
      showSavedCaptures
    />
  );
}

/** The whole step depends on the seller's own rows, so there is no static shell to promise here. */
export const instant = false;
