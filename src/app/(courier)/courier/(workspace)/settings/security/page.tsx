import type { Metadata } from "next";
import { KeyRound, LogOut, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { PasswordForm } from "@/components/account/settings-forms";
import { SignOutButton } from "@/components/auth/sign-out-button";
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

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.courierApp.settingsSecurity.title"),
    description: t("delivery.courierApp.settingsSecurity.description"),
    robots: { index: false, follow: false },
  };
}

export default function CourierSettingsSecurityPage() {
  return (
    <Suspense fallback={<SecuritySkeleton />}>
      <SecurityContent />
    </Suspense>
  );
}

async function SecurityContent() {
  const [{ t, formatDate }, { actor }] = await Promise.all([
    getServerI18n(),
    requireApprovedCourier("/courier/settings/security"),
  ]);
  const account = await getAccountProfile(actor.id);

  if (!account) {
    return <Notice tone="warning">{t("account.settings.signInAgain")}</Notice>;
  }

  const ns = "delivery.courierApp.settingsSecurity";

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
          <CourierPanelHeading icon={KeyRound} title={t(`${ns}.passwordTitle`)} />
          <div className="space-y-3 p-4 sm:p-5">
            <p className="text-xs leading-5 text-muted-foreground">{t(`${ns}.passwordBody`)}</p>
            {account.hasPassword ? (
              <PasswordForm />
            ) : (
              <div className="space-y-3">
                <Notice tone="info">{t("account.settings.passwordSocialNote")}</Notice>
                <Button asChild variant="secondary" size="sm" className="w-fit">
                  <Link href="/forgot-password">{t("account.sendPasswordResetLink")}</Link>
                </Button>
              </div>
            )}
          </div>
        </CourierPanel>

        <CourierPanel className="overflow-hidden">
          <CourierPanelHeading
            icon={LogOut}
            title={t("delivery.courierApp.settings.sessionsTitle")}
          />
          <div className="space-y-4 p-4 sm:p-5">
            <p className="text-xs leading-5 text-muted-foreground">
              {t("delivery.courierApp.settings.sessionsBody")}
            </p>
            <div className="flex flex-wrap gap-2">
              <SignOutButton
                label={t("account.signOut")}
                pendingLabel={t("account.signingOut")}
                errorLabel={t("account.signOutFailed")}
                variant="secondary"
                size="sm"
                className="w-auto"
              />
              <SignOutButton
                label={t("account.signOutEverywhere")}
                pendingLabel={t("account.endingSessions")}
                errorLabel={t("account.signOutFailed")}
                everywhere
                variant="ghost"
                size="sm"
                className="w-auto"
              />
            </div>
            <p className="text-[0.6875rem] leading-4 text-muted-foreground">
              {t("account.settings.sessionsNote")}
            </p>
          </div>
        </CourierPanel>

        <CourierPanel className="overflow-hidden lg:col-span-2">
          <CourierPanelHeading icon={ShieldCheck} title={t(`${ns}.accountTitle`)} />
          <div className="space-y-4 p-4 sm:p-5">
            <CourierFacts
              items={[
                { label: t("account.settings.emailAddressLabel"), value: account.email },
                {
                  label: t("account.emailStatusLabel"),
                  value: account.emailVerifiedAt ? (
                    <Badge tone="success">{t("common.verified")}</Badge>
                  ) : (
                    <Badge tone="accent">{t("account.notVerified")}</Badge>
                  ),
                },
                { label: t("account.memberSinceLabel"), value: formatDate(account.createdAt) },
                {
                  label: t("account.statusLabel"),
                  value:
                    account.status === "ACTIVE" ? (
                      <Badge tone="success">{t("account.active")}</Badge>
                    ) : (
                      <Badge tone="danger">{t("account.suspended")}</Badge>
                    ),
                },
              ]}
            />
            <Notice tone="info">{t(`${ns}.codeNote`)}</Notice>
            <p className="text-[0.6875rem] leading-4 text-muted-foreground">
              {t(`${ns}.twoStepNote`)}
            </p>
          </div>
        </CourierPanel>
      </div>
    </>
  );
}

function SecuritySkeleton() {
  return (
    <div role="status" aria-label="Loading">
      <Skeleton className="h-4 w-28" />
      <Skeleton className="mt-4 h-8 w-48" />
      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-56 w-full rounded-2xl" />
        <Skeleton className="h-56 w-full rounded-2xl" />
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  );
}

export const instant = false;
