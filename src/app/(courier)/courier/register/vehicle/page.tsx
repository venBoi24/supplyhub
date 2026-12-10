import type { Metadata } from "next";
import { Suspense } from "react";

import { Notice } from "@/components/ui/notice";
import { CourierOnboardingStepper } from "@/components/delivery/courier-onboarding-stepper";
import { CourierStepHead, CourierStepSkeleton } from "@/components/delivery/courier-step-head";
import { CourierVehicleStepForm } from "@/components/delivery/courier-vehicle-step-form";
import { getServerI18n } from "@/i18n/server";
import { requireCourierOnboardingAccess } from "@/server/auth/guards";
import { courierStateOf } from "@/server/delivery/courier-onboarding-row";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("delivery.courierOnboarding.vehicleTitle"),
    description: t("delivery.courierOnboarding.vehicleIntro"),
    robots: { index: false, follow: false },
  };
}

export default function CourierRegisterVehiclePage({
  searchParams,
}: PageProps<"/courier/register/vehicle">) {
  return (
    <Suspense fallback={<CourierStepSkeleton />}>
      <VehicleContent searchParams={searchParams} />
    </Suspense>
  );
}

async function VehicleContent({
  searchParams,
}: {
  searchParams: PageProps<"/courier/register/vehicle">["searchParams"];
}) {
  const [{ t }, access, params] = await Promise.all([
    getServerI18n(),
    requireCourierOnboardingAccess("vehicle"),
    searchParams,
  ]);

  const row = access.row;
  if (!row) return null;

  const saved = Array.isArray(params.saved) ? params.saved[0] : params.saved;

  return (
    <>
      <CourierOnboardingStepper state={courierStateOf(row)} active="vehicle" />

      <CourierStepHead
        title={t("delivery.courierOnboarding.vehicleTitle")}
        description={t("delivery.courierOnboarding.vehicleIntro")}
        note={t("delivery.courierOnboarding.vehicleNote")}
      />

      {saved === "1" ? (
        <Notice tone="success" className="mb-4">
          {t("delivery.courierOnboarding.identitySaved")}
        </Notice>
      ) : null}

      <div className="max-w-3xl rounded-xl border border-border bg-surface p-5 sm:p-8">
        <CourierVehicleStepForm
          defaults={{
            vehicleType: row.vehicle?.type ?? "",
            vehicleMake: row.vehicle?.make ?? "",
            vehicleModel: row.vehicle?.model ?? "",
            vehiclePlateNumber: row.vehicle?.plateNumber ?? "",
            vehicleCountryCode: row.vehicle?.countryCode ?? "TZ",
            vehicleCapacityKg: row.vehicle?.capacityKg ?? "",
          }}
          stored={{
            photo: row.documentTypes.includes("VEHICLE_PHOTO"),
            registration: row.documentTypes.includes("VEHICLE_REGISTRATION"),
          }}
        />
      </div>
    </>
  );
}

export const instant = false;
