import type { Metadata } from "next";
import { Suspense } from "react";

import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import { CompanyDetailsForm } from "@/components/vendor/company-details-form";
import { OnboardingStepper } from "@/components/vendor/onboarding-stepper";
import { StudioPageHead } from "@/components/vendor/studio-page-head";
import { listStudioCategoryOptions } from "@/features/catalog/vendor-queries";
import { getVendorForOwner } from "@/features/vendors/queries";
import { requireOnboardingAccess } from "@/server/auth/guards";
import { getServerI18n } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("studio.onboarding.companyTitle"),
    description: t("studio.onboarding.companyIntro"),
    robots: { index: false, follow: false },
  };
}

export default function OnboardingCompanyPage({
  searchParams,
}: PageProps<"/vendor/onboarding/company">) {
  return (
    <Suspense fallback={<CompanySkeleton />}>
      <CompanyContent searchParams={searchParams} />
    </Suspense>
  );
}

async function CompanyContent({
  searchParams,
}: {
  searchParams: PageProps<"/vendor/onboarding/company">["searchParams"];
}) {
  const [{ t }, access, departments] = await Promise.all([
    getServerI18n(),
    requireOnboardingAccess("company"),
    listStudioCategoryOptions(),
  ]);

  const vendor = access.vendor ? await getVendorForOwner(access.actor.id) : null;
  const params = await searchParams;
  const saved = Array.isArray(params.saved) ? params.saved[0] : params.saved;

  // `vendors.companyName` is the only column this step owns for the name, so it is what comes
  // back on reload — a draft or a finished save alike. `vendors.name` is the studio title, which
  // the account step seeds with the registrant's own name and step three replaces; the fallback
  // below is only for rows written before `companyName` existed, and those are always completed.
  const companyName =
    vendor?.companyName ?? (vendor?.companyCompletedAt ? vendor.name : undefined) ?? "";

  return (
    <>
      <OnboardingStepper
        state={{
          companyCompletedAt: access.vendor?.companyCompletedAt ?? null,
          shopCompletedAt: access.vendor?.shopCompletedAt ?? null,
          verificationSubmittedAt: access.vendor?.verificationSubmittedAt ?? null,
        }}
        active="company"
      />

      <StudioPageHead
        title={t("studio.onboarding.companyTitle")}
        description={t("studio.onboarding.companyIntro")}
      />

      {saved === "1" ? (
        <Notice tone="success" className="mb-4">
          {t("studio.onboarding.companySaved")}
        </Notice>
      ) : null}

      {/* `mobile-fields` is the same hook the auth frame uses: below `lg` it holds every field in
          this card at 16px so a phone does not zoom the page when the seller starts typing. */}
      <div className="mobile-fields max-w-3xl rounded-xl border border-border bg-surface p-5 sm:p-8">
        <CompanyDetailsForm
          defaultCompanyName={companyName}
          defaultBusinessType={vendor?.businessType ?? null}
          defaultDescription={vendor?.businessDescription ?? null}
          defaultAdditional={vendor?.additionalInfo ?? null}
          defaultDepartmentIds={
            vendor?.departments.map((department) => department.categoryId) ?? []
          }
          departments={departments}
        />
      </div>
    </>
  );
}

async function CompanySkeleton() {
  const { t } = await getServerI18n();

  return (
    <div role="status" aria-label={t("studio.loadingProfile")}>
      <Skeleton className="h-4 w-48" />
      <Skeleton className="mt-4 h-1.5 w-full max-w-md rounded-full" />
      <Skeleton className="mt-5 h-7 w-40" />
      <Skeleton className="mt-5 h-96 w-full max-w-3xl rounded-xl" />
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
