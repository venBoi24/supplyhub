import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { AuthIntro } from "@/components/auth/auth-intro";
import { AuthModeToggle } from "@/components/auth/auth-mode-toggle";
import { AuthFormSkeleton } from "@/components/auth/auth-skeleton";
import { SignUpForm } from "@/components/auth/sign-up-form";
import { getServerI18n } from "@/i18n/server";
import { getEnabledSocialProviders } from "@/server/auth/providers";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("auth.createAnAccount"),
    description: t("auth.meta.signUpDescription"),
    robots: { index: false, follow: false },
  };
}

const ACCOUNT_TYPES = ["BUYER", "SELLER"] as const;

export default function SignUpPage({ searchParams }: PageProps<"/sign-up">) {
  return (
    <Suspense fallback={<AuthFormSkeleton />}>
      <SignUpContent searchParams={searchParams} />
    </Suspense>
  );
}

async function SignUpContent({
  searchParams,
}: {
  searchParams: PageProps<"/sign-up">["searchParams"];
}) {
  const params = await searchParams;
  const { t } = await getServerI18n();

  const requested = (Array.isArray(params.accountType) ? params.accountType[0] : params.accountType)
    ?.toUpperCase()
    .trim();

  // Couriers register on their own pages, one URL per step, so an old `?accountType=COURIER` link
  // joins that flow instead of reopening the shared wizard.
  if (requested === "COURIER") {
    redirect("/courier/register/account");
  }

  const initialAccountType = ACCOUNT_TYPES.find((type) => type === requested);

  return (
    <>
      <AuthModeToggle active="sign-up" className="mb-6" />

      <AuthIntro
        eyebrow={t("auth.newAccount")}
        title={t("auth.signUpIntroTitle")}
        description={t("auth.signUpIntroBody")}
      />

      <SignUpForm
        initialAccountType={initialAccountType}
        socialProviders={getEnabledSocialProviders()}
      />

      <p className="mt-8 border-t border-border pt-6 text-sm text-muted-foreground">
        {t("auth.haveAccount")}{" "}
        <Link
          href="/sign-in"
          className="rounded-sm font-medium text-accent underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
        >
          {t("auth.signInTitle")}
        </Link>
      </p>
    </>
  );
}

export const instant = false;
