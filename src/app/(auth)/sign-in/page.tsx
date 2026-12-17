import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { AuthIntro } from "@/components/auth/auth-intro";
import { AuthModeToggle } from "@/components/auth/auth-mode-toggle";
import { AuthFormSkeleton } from "@/components/auth/auth-skeleton";
import { SignInForm } from "@/components/auth/sign-in-form";
import { SocialSignInButtons } from "@/components/auth/social-sign-in-buttons";
import { ScrubHandoffNext } from "@/components/auth/scrub-handoff-next";
import { Notice } from "@/components/ui/notice";
import { getServerI18n } from "@/i18n/server";
import { getPostSignInDestination } from "@/features/identity/sign-in-destination";
import { safeNextPath } from "@/lib/security/safe-redirect";
import { getEnabledSocialProviders } from "@/server/auth/providers";
import { getSessionActor } from "@/server/auth/session";
import { loadCourierSignInFacts } from "@/server/delivery/courier-sign-in";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("auth.signInTitle"),
    description: t("auth.meta.signInDescription"),
    robots: { index: false, follow: false },
  };
}

function queryValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const params = await searchParams;
  const nextValue = queryValue(params.next);
  const next = nextValue ? safeNextPath(nextValue, "/account") : undefined;

  const actor = await getSessionActor();
  if (actor && (actor.role === "COURIER" || actor.role === "CUSTOMER")) {
    const courier = await loadCourierSignInFacts(actor.id);
    if (actor.role === "COURIER" || courier.hasProfile) {
      redirect(
        getPostSignInDestination(
          next,
          actor.role,
          actor.vendor?.status,
          courier.hasProfile,
          courier.lifecycle,
        ),
      );
    }
  }

  return (
    <Suspense fallback={<AuthFormSkeleton />}>
      <SignInContent searchParams={searchParams} />
    </Suspense>
  );
}

const SOCIAL_NOTICE_KEY: Record<string, string> = {
  "social-unavailable": "auth.noticeSocialUnavailable",
  "social-unverified-email": "auth.noticeSocialUnverifiedEmail",
  "social-incomplete": "auth.noticeSocialIncomplete",
  "social-rate-limited": "auth.noticeSocialRateLimited",
  "social-email-failed": "auth.noticeSocialEmailFailed",
  "social-failed": "auth.noticeSocialFailed",
  "social-expired": "auth.noticeSocialExpired",
};

async function SignInContent({
  searchParams,
}: {
  searchParams: PageProps<"/sign-in">["searchParams"];
}) {
  const params = await searchParams;
  const { t } = await getServerI18n();
  const nextValue = queryValue(params.next);
  const next = nextValue ? safeNextPath(nextValue, "/account") : undefined;
  const socialProviders = getEnabledSocialProviders();
  const errorCode = queryValue(params.error);
  const socialErrorKey = errorCode ? SOCIAL_NOTICE_KEY[errorCode] : undefined;

  const notice =
    queryValue(params.reset) === "1"
      ? t("auth.noticeReset")
      : queryValue(params.verified) === "1"
        ? t("auth.noticeVerified")
        : queryValue(params.created) === "1"
          ? t("auth.noticeAccountCreated")
          : queryValue(params.signout) === "all"
            ? t("auth.noticeSignoutAll")
            : null;
  const expiredNotice = queryValue(params.expired) === "1";

  return (
    <>
      {/* The render has already read a handoff token from `next` into the form; keep it out of history. */}
      {next ? <ScrubHandoffNext /> : null}

      <AuthModeToggle active="sign-in" className="mb-6" />

      <AuthIntro
        eyebrow={t("auth.accountEyebrow")}
        title={t("auth.signInIntroTitle")}
        description={t("auth.signInIntroBody")}
      />

      {expiredNotice ? (
        <Notice tone="warning" className="mb-6">
          {t("auth.noticeSessionExpired")}
        </Notice>
      ) : notice ? (
        <Notice tone="success" className="mb-6">
          {notice}
        </Notice>
      ) : null}

      {socialErrorKey ? (
        <Notice tone="warning" className="mb-6">
          {t(socialErrorKey)}
        </Notice>
      ) : null}

      <SignInForm next={next} />

      <SocialSignInButtons providers={socialProviders} next={next} showHint className="mt-8" />

      <div className="mt-6 space-y-2 text-sm text-muted-foreground">
        <p>{t("auth.rejectedNote")}</p>
        <p>{t("auth.unverifiedNote")}</p>
      </div>

      <p className="mt-8 border-t border-border pt-6 text-sm text-muted-foreground">
        {t("auth.newToSupplyHub")}{" "}
        <Link
          href="/sign-up"
          className="rounded-sm font-medium text-accent underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
        >
          {t("auth.createAnAccount")}
        </Link>
      </p>
    </>
  );
}

export const instant = false;
