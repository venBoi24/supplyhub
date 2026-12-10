import type { Metadata } from "next";
import { Suspense } from "react";

import { Notice } from "@/components/ui/notice";
import { CourierOnboardingStepper } from "@/components/delivery/courier-onboarding-stepper";
import { CourierStepHead, CourierStepSkeleton } from "@/components/delivery/courier-step-head";
import { CourierIdentityStepForm } from "@/components/delivery/courier-identity-step-form";
import { hasNationalIdCapture } from "@/features/delivery/courier-onboarding";
import { getServerI18n } from "@/i18n/server";
import { requireCourierOnboardingAccess } from "@/server/auth/guards";
import { courierStateOf } from "@/server/delivery/courier-onboarding-row";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("delivery.courierOnboarding.identityTitle"),
    description: t("delivery.courierOnboarding.identityIntro"),
    robots: { index: false, follow: false },
  };
}

export default function CourierRegisterIdentityPage({
  searchParams,
}: PageProps<"/courier/register/identity">) {
  return (
    <Suspense fallback={<CourierStepSkeleton />}>
      <IdentityContent searchParams={searchParams} />
    </Suspense>
  );
}

async function IdentityContent({
  searchParams,
}: {
  searchParams: PageProps<"/courier/register/identity">["searchParams"];
}) {
  const [{ t }, access, params] = await Promise.all([
    getServerI18n(),
    requireCourierOnboardingAccess("identity"),
    searchParams,
  ]);

  const row = access.row;
  if (!row) return null;

  const saved = Array.isArray(params.saved) ? params.saved[0] : params.saved;
  const stored = {
    nationalId: hasNationalIdCapture(row.documentTypes),
    drivingLicence: row.documentTypes.includes("DRIVING_LICENCE"),
  };

  return (
    <>
      <CourierOnboardingStepper state={courierStateOf(row)} active="identity" />

      <CourierStepHead
        title={t("delivery.courierOnboarding.identityTitle")}
        description={t("delivery.courierOnboarding.identityIntro")}
        note={t("delivery.courierOnboarding.identityNote")}
      />

      {saved === "1" ? (
        <Notice tone="success" className="mb-4">
          {t("delivery.courierOnboarding.personalSaved")}
        </Notice>
      ) : null}

      <div className="max-w-3xl rounded-xl border border-border bg-surface p-5 sm:p-8">
        <CourierIdentityStepForm
          defaults={{
            nationalIdNumber: row.nationalIdNumber ?? "",
            drivingLicenceNumber: row.licenceNumber ?? "",
            licenceClass: row.licenceClass ?? "",
          }}
          stored={stored}
        />
      </div>
    </>
  );
}

export const instant = false;
