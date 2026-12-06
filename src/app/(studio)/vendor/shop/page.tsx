import type { Metadata } from "next";
import { Suspense } from "react";

import { StudioPageHead } from "@/components/vendor/studio-page-head";
import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import { ShopDetailsForm } from "@/components/vendor/shop-details-form";
import { getServerI18n } from "@/i18n/server";
import { getVendorForOwner } from "@/features/vendors/queries";
import { requireApprovedVendor } from "@/server/auth/guards";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return { title: t("studio.shopDetails"), robots: { index: false, follow: false } };
}

export default function VendorShopPage({ searchParams }: PageProps<"/vendor/shop">) {
  return (
    <Suspense fallback={<ShopSkeleton />}>
      <ShopContent searchParams={searchParams} />
    </Suspense>
  );
}

async function ShopContent({
  searchParams,
}: {
  searchParams: PageProps<"/vendor/shop">["searchParams"];
}) {
  const [{ t }, { actor, vendorId }, query] = await Promise.all([
    getServerI18n(),
    requireApprovedVendor("/vendor/shop"),
    searchParams,
  ]);
  const vendor = await getVendorForOwner(actor.id);
  if (!vendor || vendor.id !== vendorId) return null;
  const saved = (await query).saved === "1";

  return (
    <>
      <StudioPageHead
        title={t("studio.shopDetails")}
        description={t("studio.profileIntro", { slug: vendor.slug })}
      />
      {saved ? (
        <Notice tone="success" className="mb-4">
          {t("studio.profileSaved")}
        </Notice>
      ) : null}
      <div className="max-w-3xl rounded-xl border border-border bg-surface p-6 sm:p-8">
        <ShopDetailsForm
          defaults={{
            shopName: vendor.name,
            phone: vendor.contactPhone ?? "",
            description: vendor.description ?? "",
            address: vendor.address ?? vendor.location ?? "",
            latitude: vendor.latitude?.toString() ?? "",
            longitude: vendor.longitude?.toString() ?? "",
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
      <Skeleton className="h-7 w-40" />
      <Skeleton className="mt-2 h-3.5 w-80 max-w-full" />
      <Skeleton className="mt-5 h-64 w-full max-w-3xl rounded-xl" />
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
