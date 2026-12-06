import type { Metadata } from "next";
import { KeyRound, Languages, MailCheck, ShieldCheck, UserRound } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { PasswordForm, ProfileForm } from "@/components/account/settings-forms";
import { SubmitButton } from "@/components/forms/submit-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import {
  resendVerificationAction,
  signOutAction,
  signOutEverywhereAction,
} from "@/features/identity/actions";
import { getAccountProfile } from "@/features/identity/queries";
import { LanguageSwitcher } from "@/i18n/language-switcher";
import { getServerI18n } from "@/i18n/server";
import { requireActor } from "@/server/auth/guards";
import type { UserRole } from "@/generated/prisma/enums";

const ROLE_LABEL_KEYS: Record<UserRole, string> = {
  CUSTOMER: "account.role.customer",
  VENDOR: "account.role.vendor",
  ADMIN: "account.role.admin",
  COURIER: "account.role.courier",
  DELIVERY_COMPANY: "account.role.deliveryCompany",
};

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("account.settings.metaTitle"),
    description: t("account.settings.metaDescription"),
    robots: { index: false, follow: false },
  };
}

export default function AccountSettingsPage() {
  return (
    <Suspense fallback={<SettingsSkeleton />}>
      <SettingsContent />
    </Suspense>
  );
}

async function SettingsContent() {
  const [{ t, formatDate }, actor] = await Promise.all([
    getServerI18n(),
    requireActor("/account/settings"),
  ]);
  const profile = await getAccountProfile(actor.id);

  if (!profile) {
    return (
      <Notice tone="warning" className="my-10">
        {t("account.settings.signInAgain")}
      </Notice>
    );
  }

  return (
    <div className="space-y-6">
      <header className="border-b border-border pb-6">
        <p className="eyebrow text-muted-foreground">{t("account.settings.eyebrow")}</p>
        <h1 className="mt-3 font-display text-3xl leading-none font-medium tracking-[-0.04em] sm:text-4xl">
          {t("account.settings.title")}
        </h1>
        <p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground">
          {t("account.settings.intro")}
        </p>
      </header>

      <Section
        id="profile"
        icon={UserRound}
        title={t("account.settings.profileTitle")}
        body={t("account.settings.profileBody")}
      >
        <ProfileForm name={profile.name} phone={profile.phone} />
      </Section>

      <Section
        id="email"
        icon={MailCheck}
        title={t("account.settings.emailTitle")}
        body={t("account.settings.emailBody")}
      >
        <dl className="space-y-3 text-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <dt className="text-muted-foreground">{t("account.settings.emailAddressLabel")}</dt>
            <dd className="font-medium">{profile.email}</dd>
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <dt className="text-muted-foreground">{t("account.emailStatusLabel")}</dt>
            <dd className="flex items-center gap-2">
              {profile.emailVerifiedAt ? (
                <>
                  <Badge tone="success">{t("common.verified")}</Badge>
                  <span className="text-muted-foreground">
                    {t("account.confirmedOn", { date: formatDate(profile.emailVerifiedAt) })}
                  </span>
                </>
              ) : (
                <Badge tone="accent">{t("account.notVerified")}</Badge>
              )}
            </dd>
          </div>
        </dl>

        {!profile.emailVerifiedAt ? (
          <form action={resendVerificationAction} className="mt-5 space-y-3">
            <Notice tone="warning">{t("account.unverifiedNotice")}</Notice>
            <SubmitButton
              pendingLabel={t("account.sendingEmail")}
              variant="secondary"
              size="sm"
              className="w-fit"
            >
              {t("account.sendVerificationEmail")}
            </SubmitButton>
          </form>
        ) : null}

        <p className="mt-5 text-xs leading-5 text-muted-foreground">
          {t("account.settings.emailChangeNote")}
        </p>
      </Section>

      <Section
        id="password"
        icon={KeyRound}
        title={t("account.settings.passwordTitle")}
        body={
          profile.hasPassword
            ? t("account.settings.passwordBody")
            : t("account.settings.passwordBodySocial")
        }
      >
        {profile.hasPassword ? (
          <PasswordForm />
        ) : (
          <div className="space-y-4">
            <Notice tone="info">{t("account.settings.passwordSocialNote")}</Notice>
            <Button asChild variant="secondary" size="sm" className="w-fit">
              <Link href="/forgot-password">{t("account.sendPasswordResetLink")}</Link>
            </Button>
          </div>
        )}
      </Section>

      <Section
        id="language"
        icon={Languages}
        title={t("account.settings.languageTitle")}
        body={t("account.settings.languageBody")}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">{t("account.settings.languageHint")}</p>
          <LanguageSwitcher className="border border-border" />
        </div>
      </Section>

      <Section
        id="sessions"
        icon={ShieldCheck}
        title={t("account.settings.sessionsTitle")}
        body={t("account.settings.sessionsBody")}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
          <form action={signOutAction}>
            <SubmitButton
              pendingLabel={t("account.signingOut")}
              variant="secondary"
              size="sm"
              className="w-auto"
            >
              {t("account.signOut")}
            </SubmitButton>
          </form>
          <form action={signOutEverywhereAction}>
            <SubmitButton
              pendingLabel={t("account.endingSessions")}
              variant="ghost"
              size="sm"
              className="w-auto"
            >
              {t("account.signOutEverywhere")}
            </SubmitButton>
          </form>
        </div>
        <p className="mt-4 text-xs leading-5 text-muted-foreground">
          {t("account.settings.sessionsNote")}
        </p>
      </Section>

      <Section id="details" title={t("account.settings.detailsTitle")}>
        <dl className="space-y-3 text-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <dt className="text-muted-foreground">{t("account.accountTypeLabel")}</dt>
            <dd className="font-medium">{t(ROLE_LABEL_KEYS[profile.role])}</dd>
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <dt className="text-muted-foreground">{t("account.memberSinceLabel")}</dt>
            <dd className="font-medium">{formatDate(profile.createdAt)}</dd>
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <dt className="text-muted-foreground">{t("account.statusLabel")}</dt>
            <dd>
              {profile.status === "ACTIVE" ? (
                <Badge tone="success">{t("account.active")}</Badge>
              ) : (
                <Badge tone="danger">{t("account.suspended")}</Badge>
              )}
            </dd>
          </div>
        </dl>
      </Section>
    </div>
  );
}

function Section({
  id,
  icon: Icon,
  title,
  body,
  children,
}: {
  id: string;
  icon?: typeof UserRound;
  title: string;
  body?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      aria-labelledby={`settings-${id}`}
      className="overflow-hidden rounded-xl border border-border bg-surface"
    >
      <div className="border-b border-border px-5 py-4">
        <h2
          id={`settings-${id}`}
          className="flex items-center gap-2 text-[0.8125rem] font-semibold tracking-[-0.01em]"
        >
          {Icon ? <Icon className="size-4 text-muted-foreground" aria-hidden="true" /> : null}
          {title}
        </h2>
        {body ? (
          <p className="mt-1.5 max-w-xl text-xs leading-5 text-muted-foreground">{body}</p>
        ) : null}
      </div>
      <div className="px-5 py-5">{children}</div>
    </section>
  );
}

async function SettingsSkeleton() {
  const { t } = await getServerI18n();

  return (
    <div role="status" aria-label={t("common.loading")}>
      <div className="space-y-6">
        <div className="border-b border-border pb-6">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="mt-4 h-10 w-56 max-w-full" />
        </div>
        <Skeleton className="h-56 rounded-xl" />
        <Skeleton className="h-44 rounded-xl" />
        <Skeleton className="h-52 rounded-xl" />
      </div>
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
