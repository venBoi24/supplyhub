import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { AuthFormSkeleton } from "@/components/auth/auth-skeleton";
import { AuthIntro } from "@/components/auth/auth-intro";
import { DriverActivationForm } from "@/components/auth/driver-activation-form";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { getServerI18n } from "@/i18n/server";
import { ACCOUNT_TOKEN_PATTERN } from "@/lib/security/token-format";
import { findDriverActivation } from "@/server/delivery/seller-couriers";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("delivery.activate.metaTitle"),
    description: t("delivery.activate.metaDescription"),
    robots: { index: false, follow: false },
  };
}

/**
 * The landing point of a seller-created driver account. No session is required —
 * the one-time token in the link is the credential — and every state a link can be
 * in is answered here: unknown, already spent, expired, or ready for the driver's
 * own password and acknowledgement.
 */
export default function DriverActivationPage({ params }: PageProps<"/courier/activate/[token]">) {
  return (
    <Suspense fallback={<AuthFormSkeleton />}>
      <ActivationContent params={params} />
    </Suspense>
  );
}

async function ActivationContent({
  params,
}: {
  params: PageProps<"/courier/activate/[token]">["params"];
}) {
  const { token } = await params;
  const { t } = await getServerI18n();

  const activation = ACCOUNT_TOKEN_PATTERN.test(token) ? await findDriverActivation(token) : null;

  if (!activation) {
    return (
      <>
        <AuthIntro
          eyebrow={t("delivery.activate.eyebrow")}
          title={t("delivery.activate.invalidTitle")}
          description={t("delivery.activate.invalidBody")}
        />
        <Notice tone="danger">{t("delivery.activate.invalidNotice")}</Notice>
        <Button asChild className="mt-6 w-full">
          <Link href="/sign-in">{t("auth.signInTitle")}</Link>
        </Button>
      </>
    );
  }

  if (activation.state === "used") {
    return (
      <>
        <AuthIntro
          eyebrow={t("delivery.activate.eyebrow")}
          title={t("delivery.activate.usedTitle")}
          description={t("delivery.activate.usedBody")}
        />
        <Button asChild className="mt-6 w-full">
          <Link href="/sign-in">{t("auth.signInTitle")}</Link>
        </Button>
      </>
    );
  }

  if (activation.state === "expired") {
    return (
      <>
        <AuthIntro
          eyebrow={t("delivery.activate.eyebrow")}
          title={t("delivery.activate.expiredTitle")}
          description={t("delivery.activate.expiredBody", { seller: activation.sellerName })}
        />
        <Notice tone="warning">{t("delivery.activate.expiredNotice")}</Notice>
      </>
    );
  }

  return (
    <>
      <AuthIntro
        eyebrow={t("delivery.activate.eyebrow")}
        title={t("delivery.activate.title", { seller: activation.sellerName })}
        description={t("delivery.activate.description", {
          seller: activation.sellerName,
          name: activation.driverName,
        })}
      />

      <DriverActivationForm token={token} sellerName={activation.sellerName} />
    </>
  );
}

export const instant = false;
