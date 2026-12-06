import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { Clock, ShieldAlert } from "lucide-react";
import { Suspense } from "react";

import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import { OnboardingStepper } from "@/components/vendor/onboarding-stepper";
import { StudioPageHead } from "@/components/vendor/studio-page-head";
import { getVendorForOwner } from "@/features/vendors/queries";
import { requireActor } from "@/server/auth/guards";
import { getServerI18n } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("studio.onboarding.reviewTitle"),
    robots: { index: false, follow: false },
  };
}

export default function OnboardingReviewPage({
  searchParams,
}: PageProps<"/vendor/onboarding/review">) {
  return (
    <Suspense fallback={<ReviewSkeleton />}>
      <ReviewContent searchParams={searchParams} />
    </Suspense>
  );
}

/**
 * The page a seller lands on right after submitting step four. Nothing here links to the
 * dashboard: `requireApprovedVendor` refuses that until an administrator records a decision,
 * and this page says so out loud instead of leaving the seller to discover it.
 */
async function ReviewContent({
  searchParams,
}: {
  searchParams: PageProps<"/vendor/onboarding/review">["searchParams"];
}) {
  const [{ t, formatDate }, actor] = await Promise.all([
    getServerI18n(),
    requireActor("/vendor/onboarding"),
  ]);
  const params = await searchParams;
  const vendor = await getVendorForOwner(actor.id);

  if (!vendor || vendor.status !== "PENDING") {
    redirect("/vendor/onboarding");
  }

  const submitted = Array.isArray(params.submitted) ? params.submitted[0] : params.submitted;
  const saved = Array.isArray(params.saved) ? params.saved[0] : params.saved;
  const submittedAt = vendor.verificationSubmittedAt ?? vendor.reviewedAt ?? vendor.createdAt;

  return (
    <>
      <OnboardingStepper
        state={{
          companyCompletedAt: vendor.companyCompletedAt,
          shopCompletedAt: vendor.shopCompletedAt,
          verificationSubmittedAt: vendor.verificationSubmittedAt,
        }}
        active="review"
      />

      <StudioPageHead
        title={t("studio.onboarding.reviewTitle")}
        description={t("studio.onboarding.reviewIntro", { shop: vendor.name })}
      />

      {submitted === "1" || saved === "1" ? (
        <Notice tone="success" className="mb-4">
          {t("studio.onboarding.reviewSaved")}
        </Notice>
      ) : null}

      <div className="max-w-2xl space-y-4">
        <section className="rounded-xl border border-border bg-surface p-5 sm:p-7">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
              <Clock className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="font-display text-lg font-medium tracking-[-0.01em]">
                {t("studio.onboarding.reviewStatusTitle")}
              </h2>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                {t("studio.onboarding.reviewStatusBody")}
              </p>
              <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
                {t("studio.onboarding.reviewSubmittedOn", { date: formatDate(submittedAt) })}
              </p>
            </div>
          </div>

          <ol className="mt-6 space-y-2.5">
            {[
              t("studio.onboarding.reviewStep1"),
              t("studio.onboarding.reviewStep2"),
              t("studio.onboarding.reviewStep3"),
            ].map((item, index) => (
              <li key={item} className="flex gap-3 text-sm leading-6">
                <span className="font-mono text-xs text-muted-foreground">{index + 1}</span>
                <span>{item}</span>
              </li>
            ))}
          </ol>
        </section>

        <section className="rounded-xl border border-border bg-surface p-5 sm:p-7">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-clay-soft text-clay">
              <ShieldAlert className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="font-display text-base font-medium tracking-[-0.01em]">
                {t("studio.onboarding.reviewLockedTitle")}
              </h2>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                {t("studio.onboarding.reviewLockedBody")}
              </p>
            </div>
          </div>
        </section>

        <p className="text-xs leading-5 text-muted-foreground">
          {t("studio.onboarding.reviewCheckBack")}
        </p>
      </div>
    </>
  );
}

async function ReviewSkeleton() {
  const { t } = await getServerI18n();

  return (
    <div role="status" aria-label={t("studio.loadingProfile")}>
      <Skeleton className="h-4 w-48" />
      <Skeleton className="mt-4 h-1.5 w-full max-w-md rounded-full" />
      <Skeleton className="mt-5 h-7 w-52" />
      <Skeleton className="mt-5 h-64 w-full max-w-2xl rounded-xl" />
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
