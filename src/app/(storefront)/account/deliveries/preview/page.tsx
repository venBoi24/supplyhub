import type { Metadata } from "next";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { BuyerTrackingPreview } from "@/components/delivery/preview/buyer-tracking-preview";
import { Skeleton } from "@/components/ui/skeleton";
import { getServerI18n } from "@/i18n/server";
import { requireActor } from "@/server/auth/guards";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.preview.buyer.pageTitle"),
    description: t("delivery.preview.buyer.pageIntro"),
    robots: { index: false, follow: false },
  };
}

export default function BuyerTrackingPreviewPage() {
  return (
    <Suspense fallback={<PreviewSkeleton />}>
      <BuyerPreviewContent />
    </Suspense>
  );
}

async function BuyerPreviewContent() {
  // The sandbox exists only for local inspection; a deployed app must not offer
  // simulated deliveries next to the real workflow.
  if (process.env.NODE_ENV === "production") notFound();
  const { t } = await getServerI18n();
  await requireActor("/account/deliveries/preview");

  return (
    <div>
      <Link
        href="/account/deliveries"
        className="inline-flex items-center gap-1.5 rounded-sm text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
      >
        <ArrowLeft className="size-4" aria-hidden />
        {t("delivery.buyer.title")}
      </Link>

      <header className="mt-4 border-b border-border pb-6">
        <p className="eyebrow text-muted-foreground">{t("delivery.preview.buyer.scope")}</p>
        <h1 className="mt-3 font-display text-2xl leading-none font-medium tracking-[-0.04em] sm:text-3xl">
          {t("delivery.preview.buyer.pageTitle")}
        </h1>
        <p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground">
          {t("delivery.preview.buyer.pageIntro")}
        </p>
      </header>

      <div className="mt-6">
        <BuyerTrackingPreview />
      </div>
    </div>
  );
}

async function PreviewSkeleton() {
  const { t } = await getServerI18n();
  return (
    <div role="status" aria-label={t("common.loading")}>
      <Skeleton className="h-4 w-28" />
      <Skeleton className="mt-4 h-8 w-64 max-w-full" />
      <Skeleton className="mt-3 h-4 w-full max-w-lg" />
      <Skeleton className="mt-6 h-16 w-full rounded-xl" />
      <Skeleton className="mt-4 h-16 w-full rounded-xl" />
      <Skeleton className="mt-4 h-96 w-full rounded-xl" />
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
