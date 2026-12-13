import type { Metadata } from "next";
import { Suspense } from "react";

import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import { OnboardingStepper } from "@/components/vendor/onboarding-stepper";
import { ShopDetailsForm } from "@/components/vendor/shop-details-form";
import { StudioPageHead } from "@/components/vendor/studio-page-head";
import { getVendorForOwner } from "@/features/vendors/queries";
import { requireOnboardingAccess } from "@/server/auth/guards";
import { getServerI18n } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("studio.onboarding.shopTitle"),
    description: t("studio.onboarding.shopIntro"),
    robots: { index: false, follow: false },
  };
}

export default function OnboardingShopPage({ searchParams }: PageProps<"/vendor/onboarding/shop">) {
  return (
    <Suspense fallback={<ShopSkeleton />}>
      <ShopContent searchParams={searchParams} />
    </Suspense>
  );
}

async function ShopContent({
  searchParams,
}: {
  searchParams: PageProps<"/vendor/onboarding/shop">["searchParams"];
}) {
  const [{ t }, access] = await Promise.all([getServerI18n(), requireOnboardingAccess("shop")]);

  const vendor = await getVendorForOwner(access.actor.id);
  const params = await searchParams;
  const saved = Array.isArray(params.saved) ? params.saved[0] : params.saved;

  return (
    <>
      <OnboardingStepper
        state={{
          companyCompletedAt: access.vendor?.companyCompletedAt ?? null,
          shopCompletedAt: access.vendor?.shopCompletedAt ?? null,
          verificationSubmittedAt: access.vendor?.verificationSubmittedAt ?? null,
        }}
        active="shop"
      />

      <StudioPageHead
        title={t("studio.onboarding.shopTitle")}
        description={t("studio.onboarding.shopIntro")}
      />

      {saved === "1" ? (
        <Notice tone="success" className="mb-4">
          {t("studio.onboarding.shopSaved")}
        </Notice>
      ) : null}

      {/* The same 16px-below-`lg` field hook the company step and the auth frame use. */}
      <div className="mobile-fields max-w-3xl rounded-xl border border-border bg-surface p-5 sm:p-8">
        <ShopDetailsForm
          defaults={{
            shopName: vendor?.name ?? vendor?.companyName ?? "",
            slug: vendor?.slug ?? "",
            phone: vendor?.contactPhone ?? "",
            description: vendor?.description ?? "",
            address: vendor?.address ?? vendor?.location ?? "",
            latitude: vendor?.latitude?.toString() ?? "",
            longitude: vendor?.longitude?.toString() ?? "",
          }}
        />
      </div>
    </>
  );
}

async function ShopSkeleton() {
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
