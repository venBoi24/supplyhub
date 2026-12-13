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
 * Capture one of step four: the national ID card.
 *
 * Both sides of the card live on this page because the rule that decides whether the back is owed is
 * about the front — a two-page PDF answers the whole card on its own — and splitting them would force
 * a seller with a good scan to photograph the back of a card they have already sent.
 */
export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("studio.onboarding.stepTitles.nida"),
    description: t("studio.onboarding.verificationIntro"),
    robots: { index: false, follow: false },
  };
}

export default function OnboardingVerificationNidaPage({
  searchParams,
}: PageProps<"/vendor/onboarding/verification/nida">) {
  return (
    <Suspense fallback={<VerificationStepSkeleton />}>
      <NidaContent searchParams={searchParams} />
    </Suspense>
  );
}

async function NidaContent({
  searchParams,
}: {
  searchParams: PageProps<"/vendor/onboarding/verification/nida">["searchParams"];
}) {
  const query = await searchParams;
  const access = await requireVerificationStepAccess("nida");

  return (
    <VerificationStepView
      step="nida"
      access={access}
      token={searchParamValue(query.handoff)}
      queryState={searchParamValue(query.handoffState)}
    />
  );
}

/** The whole step depends on the seller's own rows, so there is no static shell to promise here. */
export const instant = false;
