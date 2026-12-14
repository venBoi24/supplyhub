import type { Metadata } from "next";
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  FileText,
  LifeBuoy,
  MessageSquareWarning,
  Package,
} from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import {
  CourierPageHeader,
  CourierPanel,
  CourierPanelHeading,
} from "@/components/delivery/courier-ui";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getServerI18n } from "@/i18n/server";
import { requireApprovedCourier } from "@/server/auth/guards";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.courierApp.support.title"),
    description: t("delivery.courierApp.support.description"),
    robots: { index: false, follow: false },
  };
}

export default function CourierSupportPage() {
  return (
    <Suspense fallback={<SupportSkeleton />}>
      <SupportContent />
    </Suspense>
  );
}

async function SupportContent() {
  const [{ t }] = await Promise.all([getServerI18n(), requireApprovedCourier("/courier/support")]);

  const topics = [
    {
      icon: Package,
      title: t("delivery.courierApp.support.topicOffers"),
      body: t("delivery.courierApp.support.topicOffersBody"),
    },
    {
      icon: FileText,
      title: t("delivery.courierApp.support.topicDocs"),
      body: t("delivery.courierApp.support.topicDocsBody"),
    },
    {
      icon: MessageSquareWarning,
      title: t("delivery.courierApp.support.topicDelivery"),
      body: t("delivery.courierApp.support.topicDeliveryBody"),
    },
  ];

  return (
    <>
      <CourierPageHeader
        eyebrow={t("delivery.courierApp.support.eyebrow")}
        title={t("delivery.courierApp.support.title")}
        description={t("delivery.courierApp.support.description")}
        action={
          <Button asChild variant="ghost" size="sm">
            <Link href="/courier/settings">
              <ArrowLeft className="size-4" aria-hidden="true" />
              {t("delivery.courierApp.settings.backSettings")}
            </Link>
          </Button>
        }
      />

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <CourierPanel className="overflow-hidden">
          <CourierPanelHeading
            icon={LifeBuoy}
            title={t("delivery.courierApp.support.contactTitle")}
          />
          <div className="space-y-3 p-4 sm:p-5">
            <p className="rounded-xl border border-warning/25 bg-warning/10 px-3.5 py-3 text-xs leading-5 text-warning">
              {t("delivery.courierApp.support.contactPending")}
            </p>
            <ul className="space-y-2.5 text-xs leading-5">
              <li className="flex items-start gap-2.5 rounded-xl border border-border/70 bg-surface-sunken/40 p-3">
                <MessageSquareWarning
                  className="mt-0.5 size-4 shrink-0 text-accent"
                  aria-hidden="true"
                />
                <span>{t("delivery.courierApp.support.channelDispute")}</span>
              </li>
              <li className="flex items-start gap-2.5 rounded-xl border border-border/70 bg-surface-sunken/40 p-3">
                <Bell className="mt-0.5 size-4 shrink-0 text-info" aria-hidden="true" />
                <span>{t("delivery.courierApp.support.channelNotifications")}</span>
              </li>
            </ul>
            <p className="text-[0.6875rem] leading-4 text-muted-foreground">
              {t("delivery.courierApp.settings.contactNote")}
            </p>
          </div>
        </CourierPanel>

        <div className="space-y-4">
          <CourierPanel className="overflow-hidden">
            <CourierPanelHeading
              icon={FileText}
              title={t("delivery.courierApp.support.topicsTitle")}
            />
            <ul className="divide-y divide-border/60">
              {topics.map((topic) => (
                <li key={topic.title} className="flex items-start gap-3 p-4 sm:p-5">
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-border/70 bg-surface-muted/70 text-accent">
                    <topic.icon className="size-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold">{topic.title}</p>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">{topic.body}</p>
                  </div>
                </li>
              ))}
            </ul>
          </CourierPanel>

          <CourierPanel className="p-4 sm:p-5">
            <h2 className="text-sm font-semibold">{t("delivery.courierApp.support.faqTitle")}</h2>
            <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
              {t("delivery.courierApp.support.faqBody")}
            </p>
            <Button asChild variant="secondary" size="sm" className="mt-3 w-full sm:w-auto">
              <Link href="/legal/delivery-partner-agreement">
                {t("delivery.courierApp.support.openAgreement")}
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </Button>
          </CourierPanel>
        </div>
      </div>
    </>
  );
}

function SupportSkeleton() {
  return (
    <div role="status" aria-label="Loading">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="mt-2 h-4 w-72 max-w-full" />
      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-72 w-full rounded-2xl" />
        <Skeleton className="h-72 w-full rounded-2xl" />
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  );
}

export const instant = false;
