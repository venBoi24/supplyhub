import type { Metadata } from "next";
import { ShieldCheck } from "lucide-react";
import { Suspense } from "react";

import { Badge } from "@/components/ui/badge";
import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import { OnboardingStepper } from "@/components/vendor/onboarding-stepper";
import { SellerVerificationForm } from "@/components/vendor/seller-verification-form";
import { StudioPageHead } from "@/components/vendor/studio-page-head";
import { DOCUMENT_STATUS_LABEL_KEYS, documentStatusTone } from "@/features/delivery/status";
import { getVendorForOwner } from "@/features/vendors/queries";
import { requireOnboardingAccess } from "@/server/auth/guards";
import { getServerI18n } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("studio.onboarding.verificationTitle"),
    description: t("studio.onboarding.verificationIntro"),
    robots: { index: false, follow: false },
  };
}

export default function OnboardingVerificationPage() {
  return (
    <Suspense fallback={<VerificationSkeleton />}>
      <VerificationContent />
    </Suspense>
  );
}

async function VerificationContent() {
  const [{ t }, access] = await Promise.all([
    getServerI18n(),
    requireOnboardingAccess("verification"),
  ]);

  const vendor = await getVendorForOwner(access.actor.id);
  const documents = vendor?.documents ?? [];
  const rejected = vendor?.verificationStatus === "REJECTED";

  return (
    <>
      <OnboardingStepper
        state={{
          companyCompletedAt: access.vendor?.companyCompletedAt ?? null,
          shopCompletedAt: access.vendor?.shopCompletedAt ?? null,
          verificationSubmittedAt: access.vendor?.verificationSubmittedAt ?? null,
        }}
        active="verification"
      />

      <StudioPageHead
        title={t("studio.onboarding.verificationTitle")}
        description={t("studio.onboarding.verificationIntro")}
      />

      {rejected ? (
        <Notice tone="danger" className="mb-4">
          {t("studio.onboarding.resubmissionRequired")}
          {vendor?.reviewNote ? ` ${vendor.reviewNote}` : ""}
        </Notice>
      ) : null}

      {vendor?.verificationStatus === "SUBMITTED" ? (
        <Notice tone="info" className="mb-4">
          {t("studio.onboarding.alreadySubmitted")}
        </Notice>
      ) : null}

      {documents.length > 0 ? (
        <section className="mb-4 rounded-xl border border-border bg-surface p-4 sm:p-5">
          <h2 className="text-sm font-medium">{t("studio.onboarding.submittedDocuments")}</h2>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2">
            {documents.map((document) => (
              <li
                key={document.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background px-3 py-2"
              >
                <span className="truncate text-xs">
                  {t(`studio.onboarding.documentTypes.${document.type}`)}
                </span>
                <Badge tone={documentStatusTone(document.status)} className="shrink-0">
                  {t(DOCUMENT_STATUS_LABEL_KEYS[document.status])}
                </Badge>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="max-w-3xl rounded-xl border border-border bg-surface p-5 sm:p-8">
        <div className="mb-5 flex items-start gap-3 rounded-lg bg-accent-soft p-3.5">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />
          <p className="text-xs leading-5 text-accent">{t("studio.onboarding.privacyNote")}</p>
        </div>
        <SellerVerificationForm intro={t("studio.onboarding.verificationFormIntro")} />
      </div>
    </>
  );
}

async function VerificationSkeleton() {
  const { t } = await getServerI18n();

  return (
    <div role="status" aria-label={t("studio.loadingProfile")}>
      <Skeleton className="h-4 w-48" />
      <Skeleton className="mt-4 h-1.5 w-full max-w-md rounded-full" />
      <Skeleton className="mt-5 h-7 w-52" />
      <Skeleton className="mt-5 h-[32rem] w-full max-w-3xl rounded-xl" />
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
