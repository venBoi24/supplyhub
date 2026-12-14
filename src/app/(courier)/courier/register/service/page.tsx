import type { Metadata } from "next";
import { Suspense } from "react";

import { Notice } from "@/components/ui/notice";
import { CourierOnboardingStepper } from "@/components/delivery/courier-onboarding-stepper";
import { CourierPanel } from "@/components/delivery/courier-ui";
import { CourierStepHead, CourierStepSkeleton } from "@/components/delivery/courier-step-head";
import { CourierServiceStepForm } from "@/components/delivery/courier-service-step-form";
import { getServerI18n } from "@/i18n/server";
import { requireCourierOnboardingAccess } from "@/server/auth/guards";
import { courierStateOf } from "@/server/delivery/courier-onboarding-row";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("delivery.courierOnboarding.serviceTitle"),
    description: t("delivery.courierOnboarding.serviceIntro"),
    robots: { index: false, follow: false },
  };
}

export default function CourierRegisterServicePage({
  searchParams,
}: PageProps<"/courier/register/service">) {
  return (
    <Suspense fallback={<CourierStepSkeleton />}>
      <ServiceContent searchParams={searchParams} />
    </Suspense>
  );
}

async function ServiceContent({
  searchParams,
}: {
  searchParams: PageProps<"/courier/register/service">["searchParams"];
}) {
  const [{ t }, access, params] = await Promise.all([
    getServerI18n(),
    requireCourierOnboardingAccess("service"),
    searchParams,
  ]);

  const row = access.row;
  if (!row) return null;

  const saved = Array.isArray(params.saved) ? params.saved[0] : params.saved;

  // The home pair is written by this step as well, so it is left out of the editable list rather
  // than shown, parsed and stored twice.
  const isHome = (region: string, district: string | null) =>
    region.toLowerCase() === row.region.toLowerCase() &&
    (district ?? "").toLowerCase() === row.district.toLowerCase();

  const areaLines = row.serviceAreas
    .filter((area) => !isHome(area.region, area.district))
    .map((area) => (area.district ? `${area.region}, ${area.district}` : area.region))
    .join("\n");

  return (
    <>
      <CourierOnboardingStepper state={courierStateOf(row)} active="service" />

      <CourierStepHead
        title={t("delivery.courierOnboarding.serviceTitle")}
        description={t("delivery.courierOnboarding.serviceIntro")}
      />

      {saved === "1" ? (
        <Notice tone="success" className="mb-4">
          {t("delivery.courierOnboarding.vehicleSaved")}
        </Notice>
      ) : null}

      <CourierPanel className="max-w-3xl p-5 sm:p-8">
        <CourierServiceStepForm
          defaults={{
            region: row.region,
            district: row.district,
            availabilityPreference: row.availabilityPreference ?? "",
            experienceNote: row.experienceNote ?? "",
          }}
          areaLines={areaLines}
        />
      </CourierPanel>
    </>
  );
}

export const instant = false;
