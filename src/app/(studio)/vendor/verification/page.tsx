import type { Metadata } from "next";
import { Suspense } from "react";

import { PageShell } from "@/components/storefront/page-shell";
import { Notice } from "@/components/ui/notice";
import { VerificationCaptureForm } from "@/components/vendor/verification-capture-form";
import { getServerI18n } from "@/i18n/server";
import { requireActor } from "@/server/auth/guards";
import { getVendorForOwner } from "@/features/vendors/queries";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return { title: t("studio.verificationTitle"), robots: { index: false, follow: false } };
}

export default function VendorVerificationPage() {
  return (
    <Suspense fallback={<PageShell className="pt-10 sm:pt-14">Loading…</PageShell>}>
      <VerificationContent />
    </Suspense>
  );
}

async function VerificationContent() {
  const { t } = await getServerI18n();
  const actor = await requireActor("/vendor/verification");
  const vendor = await getVendorForOwner(actor.id);
  if (!vendor) {
    return <PageShell className="pt-10 sm:pt-14">{t("studio.applicationUnderReview")}</PageShell>;
  }
  const isSubmitted =
    vendor.verificationStatus === "SUBMITTED" || vendor.verificationStatus === "APPROVED";

  return (
    <PageShell className="pt-10 sm:pt-14">
      <h1 className="font-display text-3xl font-medium tracking-[-0.03em]">
        {t("studio.verificationTitle")}
      </h1>
      <p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground">
        {t("studio.verificationBody")}
      </p>

      {isSubmitted ? (
        <Notice tone="success" className="mt-6">
          {t("studio.verificationSubmitted")}
        </Notice>
      ) : null}

      <VerificationCaptureForm />
    </PageShell>
  );
}
