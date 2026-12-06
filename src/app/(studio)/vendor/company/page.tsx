import type { Metadata } from "next";
import { Suspense } from "react";

import { StudioPageHead } from "@/components/vendor/studio-page-head";
import { CompanyDetailsForm } from "@/components/vendor/company-details-form";
import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import { getServerI18n } from "@/i18n/server";
import { listStudioCategoryOptions } from "@/features/catalog/vendor-queries";
import { getVendorForOwner } from "@/features/vendors/queries";
import { requireApprovedVendor } from "@/server/auth/guards";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return { title: t("studio.companyDetails"), robots: { index: false, follow: false } };
}

export default function VendorCompanyPage({ searchParams }: PageProps<"/vendor/company">) {
  return (
    <Suspense fallback={<CompanySkeleton />}>
      <CompanyContent searchParams={searchParams} />
    </Suspense>
  );
}

async function CompanyContent({
  searchParams,
}: {
  searchParams: PageProps<"/vendor/company">["searchParams"];
}) {
  const [{ t }, { actor, vendorId }, query, categories] = await Promise.all([
    getServerI18n(),
    requireApprovedVendor("/vendor/company"),
    searchParams,
    listStudioCategoryOptions(),
  ]);
  const vendor = await getVendorForOwner(actor.id);
  if (!vendor || vendor.id !== vendorId) {
    return null;
  }
  const saved = (await query).saved === "1";

  return (
    <>
      <StudioPageHead
        title={t("studio.companyDetails")}
        description={t("studio.profileIntro", { slug: vendor.slug })}
      />
      {saved ? (
        <Notice tone="success" className="mb-4">
          {t("studio.profileSaved")}
        </Notice>
      ) : null}
      <div className="max-w-3xl rounded-xl border border-border bg-surface p-6 sm:p-8">
        <CompanyDetailsForm
          defaultName={vendor.name}
          defaultBusinessType={vendor.businessType}
          defaultDescription={vendor.businessDescription}
          defaultAdditional={vendor.additionalInfo}
          categories={categories}
          selectedCategoryIds={vendor.intendedCategories ?? []}
        />
      </div>
    </>
  );
}

async function CompanySkeleton() {
  const { t } = await getServerI18n();
  return (
    <div role="status" aria-label={t("studio.loadingProfile")}>
      <Skeleton className="h-7 w-40" />
      <Skeleton className="mt-2 h-3.5 w-80 max-w-full" />
      <Skeleton className="mt-5 h-64 w-full max-w-3xl rounded-xl" />
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
