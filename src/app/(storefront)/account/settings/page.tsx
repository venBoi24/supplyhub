import type { Metadata } from "next";
import { KeyRound, Languages, MailCheck, Scale, ShieldCheck, UserRound } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { PasswordForm, ProfileForm } from "@/components/account/settings-forms";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import { legalDocuments } from "@/content/legal/registry";
import { resendVerificationAction } from "@/features/identity/actions";
import { SubmitButton } from "@/components/forms/submit-button";
import { getAccountProfile } from "@/features/identity/queries";
import { legalAcceptanceView } from "@/features/legal/acceptance-view";
import { LegalAcceptanceForm } from "@/features/legal/legal-acceptance-form";
import { LanguageSwitcher } from "@/i18n/language-switcher";
import { getServerI18n } from "@/i18n/server";
import { requireActor } from "@/server/auth/guards";
import type { UserRole } from "@/generated/prisma/enums";

const ROLE_LABEL_KEYS: Partial<Record<UserRole, string>> = {
  CUSTOMER: "account.role.customer",
  VENDOR: "account.role.vendor",
  ADMIN: "account.role.admin",
  COURIER: "account.role.courier",
};

/** The sections of this page, in the order they appear. The index links to these ids. */
const SETTINGS_SECTIONS = [
  { id: "profile", labelKey: "account.settings.profileTitle" },
  { id: "email", labelKey: "account.settings.emailTitle" },
  { id: "password", labelKey: "account.settings.passwordTitle" },
  { id: "language", labelKey: "account.settings.languageTitle" },
  { id: "sessions", labelKey: "account.settings.sessionsTitle" },
  { id: "details", labelKey: "account.settings.detailsTitle" },
  { id: "legal", labelKey: "account.settings.legalTitle" },
] as const;

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("account.settings.metaTitle"),
    description: t("account.settings.metaDescription"),
    robots: { index: false, follow: false },
  };
}

export default function AccountSettingsPage({ searchParams }: PageProps<"/account/settings">) {
  return (
    <Suspense fallback={<SettingsSkeleton />}>
      <SettingsContent searchParams={searchParams} />
    </Suspense>
  );
}

async function SettingsContent({
  searchParams,
}: {
  searchParams: PageProps<"/account/settings">["searchParams"];
}) {
  const [{ t, formatDate }, actor, params] = await Promise.all([
    getServerI18n(),
    requireActor("/account/settings"),
    searchParams,
  ]);
  const [profile, acceptance] = await Promise.all([
    getAccountProfile(actor.id),
    legalAcceptanceView(actor),
  ]);
  const acceptanceNote =
    acceptance.publishedCount === 0
      ? t("legal.acceptNothingOutstanding")
      : t("legal.acceptCurrentNote");

  if (!profile) {
    return (
      <Notice tone="warning" className="my-10">
        {t("account.settings.signInAgain")}
      </Notice>
    );
  }

  const verification = Array.isArray(params.verification)
    ? params.verification[0]
    : params.verification;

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

      {verification === "sent" ? (
        <Notice tone="success">{t("account.noticeEmailSent")}</Notice>
      ) : null}
      {verification === "slow-down" ? (
        <Notice tone="warning">{t("account.noticeTooManyEmails")}</Notice>
      ) : null}

      {/* One index of every section on this page, so nothing has to be hunted for. */}
      <nav
        aria-label={t("account.settings.settingsIndexTitle")}
        className="rounded-xl border border-border bg-surface px-4 py-3 lg:sticky lg:top-24 lg:z-10"
      >
        <p className="eyebrow text-muted-foreground">{t("account.settings.settingsIndexTitle")}</p>
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {SETTINGS_SECTIONS.map((section) => (
            <li key={section.id}>
              <a
                href={`#settings-${section.id}`}
                className="inline-flex min-h-9 items-center rounded-lg px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-surface-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none"
              >
                {t(section.labelKey)}
              </a>
            </li>
          ))}
        </ul>
      </nav>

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
        <p className="mt-4 text-xs leading-5 text-muted-foreground">
          {t("account.settings.sessionsNote")}
        </p>
      </Section>

      <Section id="details" title={t("account.settings.detailsTitle")}>
        <dl className="space-y-3 text-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <dt className="text-muted-foreground">{t("account.accountTypeLabel")}</dt>
            <dd className="font-medium">
              {t(ROLE_LABEL_KEYS[profile.role] ?? "account.role.customer")}
            </dd>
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

      <Section
        id="legal"
        icon={Scale}
        title={t("account.settings.legalTitle")}
        body={t("account.settings.legalBody")}
      >
        {acceptance.supported ? (
          <div data-legal-acceptance-panel className="mb-6 space-y-3">
            <h3 className="text-[0.8125rem] font-semibold tracking-[-0.01em]">
              {t("legal.acceptHeading")}
            </h3>
            <LegalAcceptanceForm documents={acceptance.controls} note={acceptanceNote} />
          </div>
        ) : null}

        <ul className="flex flex-wrap gap-x-6 gap-y-3 text-sm">
          <li>
            <Link
              href="/legal"
              className="rounded-sm text-accent underline-offset-4 transition-colors hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none"
            >
              {t("footer.legalCenter")}
            </Link>
          </li>
          {legalDocuments.map((document) => (
            <li key={document.slug}>
              <Link
                href={`/legal/${document.slug}`}
                className="rounded-sm text-accent underline-offset-4 transition-colors hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none"
              >
                {t(document.labelKey)}
              </Link>
            </li>
          ))}
        </ul>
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
      className="scroll-mt-28 overflow-hidden rounded-xl border border-border bg-surface"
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
