import type { Metadata } from "next";
import { ArrowLeft, FlaskConical } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { SellerHandoverPreview } from "@/components/delivery/preview/seller-handover-preview";
import { StudioPageHead } from "@/components/vendor/studio-page-head";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { getServerI18n } from "@/i18n/server";
import { requireApprovedVendor } from "@/server/auth/guards";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.preview.seller.pageTitle"),
    description: t("delivery.preview.seller.pageIntro"),
    robots: { index: false, follow: false },
  };
}

export default function SellerDeliveryPreviewPage() {
  return (
    <Suspense fallback={<PreviewSkeleton />}>
      <SellerPreviewContent />
    </Suspense>
  );
}

async function SellerPreviewContent() {
  // The sandbox exists only for local inspection; a deployed app must not offer
  // simulated handovers next to the real workflow.
  if (process.env.NODE_ENV === "production") notFound();
  const { t } = await getServerI18n();
  await requireApprovedVendor("/vendor/deliveries/preview");

  return (
    <>
      <Link
        href="/vendor/deliveries"
        className="mb-3 inline-flex items-center gap-1.5 rounded-sm text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
      >
        <ArrowLeft className="size-4" aria-hidden />
        {t("delivery.seller.title")}
      </Link>

      <StudioPageHead
        title={t("delivery.preview.seller.pageTitle")}
        description={t("delivery.preview.seller.pageIntro")}
        action={
          <Badge tone="clay">
            <FlaskConical className="size-3" aria-hidden="true" />
            {t("delivery.preview.badge")}
          </Badge>
        }
      />

      <SellerHandoverPreview />
    </>
  );
}

async function PreviewSkeleton() {
  const { t } = await getServerI18n();
  return (
    <div role="status" aria-label={t("common.loading")}>
      <Skeleton className="h-8 w-64 max-w-full" />
      <Skeleton className="mt-3 h-4 w-full max-w-lg" />
      <Skeleton className="mt-5 h-16 w-full rounded-xl" />
      <Skeleton className="mt-4 h-16 w-full rounded-xl" />
      <Skeleton className="mt-4 h-96 w-full rounded-xl" />
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
