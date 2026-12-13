import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { AuthFormSkeleton } from "@/components/auth/auth-skeleton";
import { AuthIntro } from "@/components/auth/auth-intro";
import { OtpForm } from "@/components/auth/otp-form";
import { ScrubHandoffNext } from "@/components/auth/scrub-handoff-next";
import { SubmitButton } from "@/components/forms/submit-button";
import { Notice } from "@/components/ui/notice";
import { Button } from "@/components/ui/button";
import { cancelSignInOtpAction, resendSignInOtpAction } from "@/features/identity/actions";
import { getServerI18n } from "@/i18n/server";
import { safeNextPath } from "@/lib/security/safe-redirect";
import { getPendingSignIn } from "@/server/auth/session";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("auth.meta.verifySignInTitle"),
    description: t("auth.meta.verifySignInDescription"),
    robots: { index: false, follow: false },
  };
}

export default function VerifySignInPage({ searchParams }: PageProps<"/verify-sign-in">) {
  return (
    <Suspense fallback={<AuthFormSkeleton />}>
      <VerifySignInContent searchParams={searchParams} />
    </Suspense>
  );
}

function queryValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Rendered only while a session is waiting for its code. Without a pending session there is
 * nothing to confirm, so the page offers a way back to the ordinary sign-in rather than a
 * form that could only ever fail.
 */
async function VerifySignInContent({
  searchParams,
}: {
  searchParams: PageProps<"/verify-sign-in">["searchParams"];
}) {
  const params = await searchParams;
  const { t } = await getServerI18n();
  const pending = await getPendingSignIn();
  const email = pending?.email || "";

  if (!pending) {
    return (
      <>
        <AuthIntro
          eyebrow={t("auth.accountEyebrow")}
          title={t("auth.nothingToVerifyTitle")}
          description={t("auth.nothingToVerifyBody")}
        />

        <Button asChild className="mt-6 w-full">
          <Link href="/sign-in">{t("auth.signInTitle")}</Link>
        </Button>
      </>
    );
  }

  const sent = queryValue(params.sent) === "1";
  const error = queryValue(params.error);
  // Where the visitor was heading before the provider asked for a code. `safeNextPath` keeps it a
  // path on this site, and it travels in the form rather than in a cookie because this render is the
  // only place that knows it.
  const requested = queryValue(params.next);
  const next = requested ? safeNextPath(requested, "/account") : undefined;

  return (
    <>
      {/* Same rule as the sign-in page: a handoff token in `next` belongs to this render only. */}
      {next ? <ScrubHandoffNext /> : null}

      <AuthIntro
        eyebrow={t("auth.accountEyebrow")}
        title={t("auth.verifyCodeTitle")}
        description={t("auth.verifyCodeBody", { email })}
      />

      {sent ? (
        <Notice tone="success" className="mb-6">
          {t("auth.noticeCodeSent", { email })}
        </Notice>
      ) : null}

      {error === "slow-down" ? (
        <Notice tone="warning" className="mb-6">
          {t("auth.noticeSendRateLimited")}
        </Notice>
      ) : null}

      {error === "send-failed" ? (
        <Notice tone="danger" className="mb-6">
          {t("auth.noticeSendFailed")}
        </Notice>
      ) : null}

      <OtpForm next={next} />

      <form action={resendSignInOtpAction} className="mt-4">
        <SubmitButton variant="secondary" className="w-full" pendingLabel={t("auth.resendingCode")}>
          {t("auth.resendCode")}
        </SubmitButton>
      </form>

      <p className="mt-4 text-xs leading-5 text-muted-foreground">{t("auth.verifyCodeHint")}</p>

      <form action={cancelSignInOtpAction} className="mt-6 border-t border-border pt-6">
        <SubmitButton
          variant="link"
          className="min-h-11 w-full justify-center"
          pendingLabel={t("auth.useAnotherAccount")}
        >
          {t("auth.useAnotherAccount")}
        </SubmitButton>
      </form>
    </>
  );
}

export const instant = false;
