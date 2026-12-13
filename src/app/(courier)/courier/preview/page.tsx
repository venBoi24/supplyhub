import type { Metadata } from "next";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { CourierWorkflowPreview } from "@/components/delivery/preview/courier-workflow";
import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import { getServerI18n } from "@/i18n/server";
import { requireCourier } from "@/server/auth/guards";
import { getCourierProfileByUser } from "@/server/delivery/queries";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.preview.courier.pageTitle"),
    description: t("delivery.preview.courier.pageIntro"),
    robots: { index: false, follow: false },
  };
}

export default function CourierPreviewPage() {
  return (
    <Suspense fallback={<PreviewSkeleton />}>
      <CourierPreviewContent />
    </Suspense>
  );
}

async function CourierPreviewContent() {
  // The sandbox exists only for local inspection; a deployed app must not offer
  // simulated deliveries next to the real workflow.
  if (process.env.NODE_ENV === "production") notFound();
  const [{ t }, { actor }] = await Promise.all([
    getServerI18n(),
    requireCourier("/courier/preview"),
  ]);
  const profile = await getCourierProfileByUser(actor.id);

  return (
    <div>
      <Link
        href="/courier"
        className="inline-flex items-center gap-1.5 rounded-sm text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
      >
        <ArrowLeft className="size-4" aria-hidden />
        {t("delivery.courier.title")}
      </Link>

      <div className="mt-4 border-b border-border pb-5">
        <p className="eyebrow text-muted-foreground">{t("delivery.preview.courier.scope")}</p>
        <h1 className="mt-2 font-display text-2xl font-semibold tracking-[-0.03em] sm:text-[1.75rem]">
          {t("delivery.preview.courier.pageTitle")}
        </h1>
        <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground sm:text-[0.8125rem]">
          {t("delivery.preview.courier.pageIntro")}
        </p>
      </div>

      {profile && profile.status !== "APPROVED" ? (
        <Notice tone="info" className="mt-4">
          <span className="font-medium">{t("delivery.preview.courier.pendingNoticeTitle")}</span>
          <span className="mt-0.5 block text-xs leading-5">
            {t("delivery.preview.courier.pendingNoticeBody")}
          </span>
        </Notice>
      ) : null}

      <div className="mt-4">
        <CourierWorkflowPreview />
      </div>
    </div>
  );
}

async function PreviewSkeleton() {
  const { t } = await getServerI18n();
  return (
    <div role="status" aria-label={t("common.loading")}>
      <Skeleton className="h-4 w-28" />
      <Skeleton className="mt-4 h-7 w-56" />
      <Skeleton className="mt-2 h-3.5 w-80 max-w-full" />
      <Skeleton className="mt-4 h-16 w-full rounded-xl" />
      <Skeleton className="mt-4 h-16 w-full rounded-xl" />
      <Skeleton className="mt-4 h-96 w-full rounded-xl" />
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
