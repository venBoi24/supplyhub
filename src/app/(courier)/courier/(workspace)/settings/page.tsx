import type { Metadata } from "next";
import {
  Car,
  LifeBuoy,
  LockKeyhole,
  MessageSquareWarning,
  Scale,
  ShieldCheck,
  SlidersHorizontal,
  UserRound,
} from "lucide-react";
import { Suspense } from "react";

import { CourierCategoryCard, CourierPageHeader } from "@/components/delivery/courier-ui";
import { Badge } from "@/components/ui/badge";
import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import {
  courierApplicationLifecycle,
  courierLifecycleLabelKey,
  courierLifecycleTone,
} from "@/features/delivery/courier-status";
import { getServerI18n } from "@/i18n/server";
import { requireApprovedCourier } from "@/server/auth/guards";
import { getCourierProfileByUser } from "@/server/delivery/queries";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.courierApp.settings.title"),
    description: t("delivery.courierApp.settings.description"),
    robots: { index: false, follow: false },
  };
}

export default function CourierSettingsPage() {
  return (
    <Suspense fallback={<SettingsSkeleton />}>
      <SettingsContent />
    </Suspense>
  );
}

async function SettingsContent() {
  const [{ t }, { actor }] = await Promise.all([
    getServerI18n(),
    requireApprovedCourier("/courier/settings"),
  ]);
  const profile = await getCourierProfileByUser(actor.id);

  if (!profile) {
    return <Notice tone="warning">{t("account.settings.signInAgain")}</Notice>;
  }

  const lifecycle = courierApplicationLifecycle(
    profile.status,
    profile.applications[0]?.status ?? null,
  );
  const vehicle = profile.vehicles[0] ?? null;
  const ns = "delivery.courierApp.settingsNav";

  return (
    <>
      <CourierPageHeader
        eyebrow={t("delivery.courierApp.settings.eyebrow")}
        title={t("delivery.courierApp.settings.title")}
        description={t("delivery.courierApp.settings.description")}
      />

      <div className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <CourierCategoryCard
          href="/courier/settings/account"
          icon={UserRound}
          title={t(`${ns}.account.title`)}
          body={t(`${ns}.account.body`)}
        />
        <CourierCategoryCard
          href="/courier/settings/verification"
          icon={ShieldCheck}
          title={t(`${ns}.verification.title`)}
          body={t(`${ns}.verification.body`)}
          meta={
            <Badge tone={courierLifecycleTone(lifecycle)}>
              {t(courierLifecycleLabelKey(lifecycle, profile.registrationSource))}
            </Badge>
          }
        />
        <CourierCategoryCard
          href="/courier/settings/vehicle"
          icon={Car}
          title={t(`${ns}.vehicle.title`)}
          body={t(`${ns}.vehicle.body`)}
          meta={
            vehicle ? (
              <Badge tone="neutral">{t(`delivery.statuses.vehicle.${vehicle.type}`)}</Badge>
            ) : (
              <Badge tone="neutral">{t(`${ns}.vehicle.none`)}</Badge>
            )
          }
        />
        <CourierCategoryCard
          href="/courier/settings/issues"
          icon={MessageSquareWarning}
          title={t(`${ns}.issues.title`)}
          body={t(`${ns}.issues.body`)}
        />
        <CourierCategoryCard
          href="/courier/support"
          icon={LifeBuoy}
          title={t(`${ns}.support.title`)}
          body={t(`${ns}.support.body`)}
        />
        <CourierCategoryCard
          href="/courier/settings/security"
          icon={LockKeyhole}
          title={t(`${ns}.security.title`)}
          body={t(`${ns}.security.body`)}
        />
        <CourierCategoryCard
          href="/courier/settings/preferences"
          icon={SlidersHorizontal}
          title={t(`${ns}.preferences.title`)}
          body={t(`${ns}.preferences.body`)}
        />
        <CourierCategoryCard
          href="/courier/settings/legal"
          icon={Scale}
          title={t(`${ns}.legal.title`)}
          body={t(`${ns}.legal.body`)}
        />
      </div>
    </>
  );
}

function SettingsSkeleton() {
  return (
    <div role="status" aria-label="Loading">
      <Skeleton className="h-8 w-40" />
      <Skeleton className="mt-2 h-4 w-72 max-w-full" />
      <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 8 }).map((_, index) => (
          <Skeleton key={index} className="h-24 w-full rounded-[1rem]" />
        ))}
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  );
}

export const instant = false;
