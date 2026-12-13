import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { SellerAccountStepForm } from "@/components/vendor/seller-account-step-form";
import { OnboardingStepper } from "@/components/vendor/onboarding-stepper";
import { StudioPageHead } from "@/components/vendor/studio-page-head";
import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import { legalAcceptanceViewForFlow } from "@/features/legal/acceptance-view";
import { emptyOnboardingState } from "@/features/vendors/onboarding";
import { getServerI18n } from "@/i18n/server";
import { getEnabledSocialProviders } from "@/server/auth/providers";
import { getSessionActor } from "@/server/auth/session";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("studio.onboarding.accountTitle"),
    description: t("studio.onboarding.accountIntro"),
    robots: { index: false, follow: false },
  };
}

export default function VendorRegisterAccountPage() {
  return (
    <Suspense fallback={<AccountStepSkeleton />}>
      <AccountContent />
    </Suspense>
  );
}

async function AccountContent() {
  const [{ t }, actor] = await Promise.all([getServerI18n(), getSessionActor()]);

  // The account is what this page creates. Someone who already has one is sent to the step their
  // application actually stopped at, which is the same rule `/vendor/onboarding` applies on every
  // other entry point, so a bookmark or an old link cannot leave a signed-in seller stranded here.
  if (actor) {
    redirect("/vendor/onboarding");
  }

  // A seller applies to the platform in their own name, so the seller pack is what this page asks
  // about; the set is the server's, and empty until the pack is published.
  const acceptance = await legalAcceptanceViewForFlow("SELLER_SIGN_UP");

  return (
    <>
      <OnboardingStepper state={emptyOnboardingState()} active="account" />

      <StudioPageHead
        title={t("studio.onboarding.accountTitle")}
        description={t("studio.onboarding.accountIntro")}
        note={t("studio.onboarding.accountNote")}
      />

      <div className="max-w-3xl rounded-xl border border-border bg-surface p-5 sm:p-8">
        <SellerAccountStepForm
          socialProviders={getEnabledSocialProviders()}
          acceptance={acceptance.controls}
        />
      </div>

      <Notice tone="info" className="mt-4 text-xs leading-5">
        {t("auth.haveAccount")}{" "}
        <a
          href="/sign-in?next=%2Fvendor%2Fonboarding"
          className="rounded font-medium underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          {t("auth.signInTitle")}
        </a>
      </Notice>
    </>
  );
}

/** The same loading shape the later steps use, so a slow read never shows a half-built form. */
async function AccountStepSkeleton() {
  const { t } = await getServerI18n();

  return (
    <div role="status" aria-label={t("common.loading")}>
      <Skeleton className="h-4 w-56" />
      <Skeleton className="mt-2 h-1.5 w-full max-w-md rounded-full" />
      <Skeleton className="mt-5 h-7 w-52" />
      <Skeleton className="mt-2 h-3.5 w-72 max-w-full" />
      <Skeleton className="mt-5 h-[26rem] w-full max-w-3xl rounded-xl" />
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
