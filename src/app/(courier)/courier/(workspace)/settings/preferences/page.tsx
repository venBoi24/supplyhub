import type { Metadata } from "next";
import { Bell, Languages, Wallet } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { ActionForm } from "@/components/delivery/action-form";
import {
  CourierBackLink,
  CourierPageHeader,
  CourierPanel,
  CourierPanelHeading,
} from "@/components/delivery/courier-ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import { countUnreadAccountNotifications } from "@/features/account/notifications";
import { setFeeCollectionMethodsAction } from "@/features/delivery/actions";
import { LanguageSwitcher } from "@/i18n/language-switcher";
import { getServerI18n } from "@/i18n/server";
import { requireApprovedCourier } from "@/server/auth/guards";
import { getCourierProfileByUser } from "@/server/delivery/queries";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.courierApp.settingsPreferences.title"),
    description: t("delivery.courierApp.settingsPreferences.description"),
    robots: { index: false, follow: false },
  };
}

export default function CourierSettingsPreferencesPage() {
  return (
    <Suspense fallback={<PreferencesSkeleton />}>
      <PreferencesContent />
    </Suspense>
  );
}

async function PreferencesContent() {
  const [{ t }, { actor }] = await Promise.all([
    getServerI18n(),
    requireApprovedCourier("/courier/settings/preferences"),
  ]);
  const [profile, unreadCount] = await Promise.all([
    getCourierProfileByUser(actor.id),
    countUnreadAccountNotifications(actor.id),
  ]);

  if (!profile) {
    return <Notice tone="warning">{t("account.settings.signInAgain")}</Notice>;
  }

  const ns = "delivery.courierApp.settingsPreferences";
  const settings = "delivery.courierApp.settings";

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
          <CourierPanelHeading icon={Languages} title={t(`${settings}.languageTitle`)} />
          <div className="space-y-3 p-4 sm:p-5">
            <p className="text-xs leading-5 text-muted-foreground">
              {t(`${settings}.languageBody`)}
            </p>
            <LanguageSwitcher className="w-full border border-border/70 bg-surface-sunken/40" />
            <p className="text-[0.6875rem] leading-4 text-muted-foreground">
              {t(`${ns}.languageNote`)}
            </p>
          </div>
        </CourierPanel>

        <CourierPanel className="overflow-hidden">
          <CourierPanelHeading
            icon={Bell}
            title={t(`${settings}.notificationsTitle`)}
            meta={
              unreadCount > 0 ? (
                <Badge tone="accent">
                  {t("delivery.courier.notificationsUnread", { count: unreadCount })}
                </Badge>
              ) : undefined
            }
          />
          <div className="space-y-3 p-4 sm:p-5">
            <p className="text-xs leading-5 text-muted-foreground">
              {t(`${settings}.notificationsBody`)}
            </p>
            <p className="text-xs leading-5 text-muted-foreground">{t(`${ns}.channelNote`)}</p>
            <Button asChild variant="secondary" size="sm" className="w-fit">
              <Link href="/courier/notifications">{t(`${ns}.openNotifications`)}</Link>
            </Button>
          </div>
        </CourierPanel>

        <CourierPanel className="overflow-hidden lg:col-span-2">
          <CourierPanelHeading icon={Wallet} title={t(`${settings}.feeMethodsTitle`)} />
          <div className="space-y-3 p-4 sm:p-5">
            <p className="text-xs leading-5 text-muted-foreground">
              {t("delivery.courier.feeMethodsIntro")}
            </p>
            <ActionForm
              action={setFeeCollectionMethodsAction}
              submitLabel={t("delivery.courier.feeMethodsSubmit")}
              pendingLabel={t("delivery.common.saving")}
              variant="secondary"
            >
              <fieldset className="flex flex-wrap gap-x-6 gap-y-2.5">
                <legend className="sr-only">{t("delivery.courier.feeMethodsTitle")}</legend>
                {(["CASH", "MOBILE_MONEY", "OTHER"] as const).map((method) => (
                  <label key={method} className="flex min-h-11 items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      name="methods"
                      value={method}
                      defaultChecked={profile.feeCollectionMethods.includes(method)}
                      className="size-4 accent-[var(--accent)]"
                    />
                    {t(`delivery.fee.methods.${method}`)}
                  </label>
                ))}
              </fieldset>
            </ActionForm>
            <p className="text-[0.6875rem] leading-4 text-muted-foreground">
              {t("delivery.fee.payDirectNote")}
            </p>
          </div>
        </CourierPanel>
      </div>
    </>
  );
}

function PreferencesSkeleton() {
  return (
    <div role="status" aria-label="Loading">
      <Skeleton className="h-4 w-28" />
      <Skeleton className="mt-4 h-8 w-56" />
      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-44 w-full rounded-2xl" />
        <Skeleton className="h-44 w-full rounded-2xl" />
        <Skeleton className="h-40 w-full rounded-2xl lg:col-span-2" />
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  );
}

export const instant = false;
