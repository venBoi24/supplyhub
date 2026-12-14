import type { Metadata } from "next";
import { Suspense } from "react";

import { Notice } from "@/components/ui/notice";
import { CourierOnboardingStepper } from "@/components/delivery/courier-onboarding-stepper";
import { CourierPanel } from "@/components/delivery/courier-ui";
import { CourierStepHead, CourierStepSkeleton } from "@/components/delivery/courier-step-head";
import { CourierPersonalStepForm } from "@/components/delivery/courier-personal-step-form";
import { getServerI18n } from "@/i18n/server";
import { requireCourierOnboardingAccess } from "@/server/auth/guards";
import { courierStateOf } from "@/server/delivery/courier-onboarding-row";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("delivery.courierOnboarding.personalTitle"),
    description: t("delivery.courierOnboarding.personalIntro"),
    robots: { index: false, follow: false },
  };
}

export default function CourierRegisterPersonalPage({
  searchParams,
}: PageProps<"/courier/register/personal">) {
  return (
    <Suspense fallback={<CourierStepSkeleton />}>
      <PersonalContent searchParams={searchParams} />
    </Suspense>
  );
}

async function PersonalContent({
  searchParams,
}: {
  searchParams: PageProps<"/courier/register/personal">["searchParams"];
}) {
  const [{ t }, access, params] = await Promise.all([
    getServerI18n(),
    requireCourierOnboardingAccess("personal"),
    searchParams,
  ]);

  const row = access.row;
  if (!row) {
    // Unreachable in practice: the guard sends an applicant with no profile back to step one.
    return null;
  }

  const saved = Array.isArray(params.saved) ? params.saved[0] : params.saved;

  return (
    <>
      <CourierOnboardingStepper state={courierStateOf(row)} active="personal" />

      <CourierStepHead
        title={t("delivery.courierOnboarding.personalTitle")}
        description={t("delivery.courierOnboarding.personalIntro")}
      />

      {saved === "1" ? (
        <Notice tone="success" className="mb-4">
          {t("delivery.courierOnboarding.accountSaved")}
        </Notice>
      ) : null}

      <CourierPanel className="max-w-3xl p-5 sm:p-8">
        <CourierPersonalStepForm
          defaults={{
            residentialAddress: row.residentialAddress ?? "",
            dateOfBirth: row.dateOfBirth ? row.dateOfBirth.toISOString().slice(0, 10) : "",
            emergencyContactName: row.emergencyContactName ?? "",
            emergencyContactPhone: row.emergencyContactPhone ?? "",
          }}
        />
      </CourierPanel>
    </>
  );
}

export const instant = false;
