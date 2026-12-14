import type { Metadata } from "next";
import { Camera, IdCard, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { ProfileForm } from "@/components/account/settings-forms";
import {
  CourierBackLink,
  CourierFacts,
  CourierPageHeader,
  CourierPanel,
  CourierPanelHeading,
} from "@/components/delivery/courier-ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import { getAccountProfile } from "@/features/identity/queries";
import { getServerI18n } from "@/i18n/server";
import { requireApprovedCourier } from "@/server/auth/guards";
import { getCourierProfileByUser } from "@/server/delivery/queries";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.courierApp.settingsAccount.title"),
    description: t("delivery.courierApp.settingsAccount.description"),
    robots: { index: false, follow: false },
  };
}

export default function CourierSettingsAccountPage() {
  return (
    <Suspense fallback={<AccountSkeleton />}>
      <AccountContent />
    </Suspense>
  );
}

async function AccountContent() {
  const [{ t, formatDate }, { actor }] = await Promise.all([
    getServerI18n(),
    requireApprovedCourier("/courier/settings/account"),
  ]);
  const [account, profile] = await Promise.all([
    getAccountProfile(actor.id),
    getCourierProfileByUser(actor.id),
  ]);

  if (!account || !profile) {
    return <Notice tone="warning">{t("account.settings.signInAgain")}</Notice>;
  }

  const ns = "delivery.courierApp.settingsAccount";
  const sellerName = profile.vendor?.companyName || profile.vendor?.name || null;
  const photo = profile.applications[0]?.documents.find(
    (document) => document.type === "PROFILE_PHOTO",
  );

  return (
    <>
      <CourierBackLink
        href="/courier/settings"
        label={t("delivery.courierApp.settings.backSettings")}
      />
      <CourierPageHeader
        eyebrow={t("delivery.courierApp.settings.title")}
        title={t(`${ns}.title`)}
        description={t(`${ns}.description`)}
      />

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <CourierPanel className="overflow-hidden">
          <CourierPanelHeading icon={IdCard} title={t(`${ns}.profileTitle`)} />
          <div className="space-y-4 p-4 sm:p-5">
            <p className="text-xs leading-5 text-muted-foreground">{t(`${ns}.profileBody`)}</p>
            <ProfileForm name={account.name} phone={account.phone} />
          </div>
        </CourierPanel>

        <CourierPanel className="overflow-hidden">
          <CourierPanelHeading icon={ShieldCheck} title={t(`${ns}.recordTitle`)} />
          <div className="p-4 sm:p-5">
            <CourierFacts
              items={[
                { label: t("delivery.common.name"), value: profile.legalName },
                { label: t("delivery.common.phone"), value: profile.phone },
                {
                  label: t(`${ns}.areaLabel`),
                  value: `${profile.region}${profile.district ? `, ${profile.district}` : ""}`,
                },
                {
                  label: t(`${ns}.driverTypeLabel`),
                  value: sellerName
                    ? t(`${ns}.driverTypeManaged`, { seller: sellerName })
                    : t(`${ns}.driverTypeIndependent`),
                },
                {
                  label: t("delivery.courier.applicationStatusLabel"),
                  value: (
                    <Badge tone={profile.status === "APPROVED" ? "success" : "accent"}>
                      {t(`delivery.statuses.account.${profile.status}`)}
                    </Badge>
                  ),
                },
                {
                  label: t("delivery.common.approvedOn"),
                  value: profile.approvedAt ? formatDate(profile.approvedAt) : "—",
                },
              ]}
            />
            <div className="mt-4 flex flex-wrap gap-2">
              <Button asChild variant="secondary" size="sm">
                <Link href="/courier/details">{t(`${ns}.editRecordAction`)}</Link>
              </Button>
              <Button asChild variant="ghost" size="sm">
                <Link href="/courier/profile">{t("delivery.courierApp.settings.editProfile")}</Link>
              </Button>
            </div>
          </div>
        </CourierPanel>

        <CourierPanel className="overflow-hidden lg:col-span-2">
          <CourierPanelHeading icon={Camera} title={t(`${ns}.photoTitle`)} />
          <div className="flex flex-wrap items-center gap-4 p-4 sm:p-5">
            <span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-2xl border border-border/70 bg-surface-muted/70 text-sm font-semibold text-accent">
              {photo ? (
                // The private media route serves this courier's own document with `private, no-store`.
                <img
                  src={`/api/delivery/documents/${photo.id}`}
                  alt=""
                  className="size-full object-cover"
                />
              ) : (
                t(`${ns}.photoFallback`)
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-xs leading-5 text-muted-foreground">{t(`${ns}.photoBody`)}</p>
              <Button asChild variant="secondary" size="sm" className="mt-3 w-fit">
                <Link href="/courier/documents">
                  {photo ? t(`${ns}.photoReplaceAction`) : t(`${ns}.photoUploadAction`)}
                </Link>
              </Button>
            </div>
          </div>
        </CourierPanel>
      </div>
    </>
  );
}

function AccountSkeleton() {
  return (
    <div role="status" aria-label="Loading">
      <Skeleton className="h-4 w-28" />
      <Skeleton className="mt-4 h-8 w-56" />
      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-64 w-full rounded-2xl" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  );
}

export const instant = false;
