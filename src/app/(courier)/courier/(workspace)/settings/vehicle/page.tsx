import type { Metadata } from "next";
import { Car, FileText, MapPinned } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import {
  CourierBackLink,
  CourierEmptyState,
  CourierFacts,
  CourierPageHeader,
  CourierPanel,
  CourierPanelHeading,
} from "@/components/delivery/courier-ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import { DOCUMENT_STATUS_LABEL_KEYS, documentStatusTone } from "@/features/delivery/status";
import type { DeliveryDocumentStatus } from "@/generated/prisma/enums";
import { getServerI18n } from "@/i18n/server";
import { requireApprovedCourier } from "@/server/auth/guards";
import { loadCourierOnboardingRow } from "@/server/delivery/courier-onboarding-row";

const VEHICLE_DOCUMENT_TYPES = ["VEHICLE_PHOTO", "VEHICLE_REGISTRATION", "VEHICLE_AUTHORIZATION"];

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.courierApp.settingsVehicle.title"),
    description: t("delivery.courierApp.settingsVehicle.description"),
    robots: { index: false, follow: false },
  };
}

export default function CourierSettingsVehiclePage() {
  return (
    <Suspense fallback={<VehicleSkeleton />}>
      <VehicleContent />
    </Suspense>
  );
}

async function VehicleContent() {
  const [{ t, formatDate }, { actor }] = await Promise.all([
    getServerI18n(),
    requireApprovedCourier("/courier/settings/vehicle"),
  ]);
  const row = await loadCourierOnboardingRow(actor.id);

  if (!row) {
    return <Notice tone="warning">{t("account.settings.signInAgain")}</Notice>;
  }

  const ns = "delivery.courierApp.settingsVehicle";
  const vehicle = row.vehicle;
  const vehicleDocuments = row.documents.filter((document) =>
    VEHICLE_DOCUMENT_TYPES.includes(document.type),
  );

  return (
    <>
      <CourierBackLink
        href="/courier/settings"
        label={t("delivery.courierApp.settings.backSettings")}
      />
      <CourierPageHeader
        eyebrow={t("delivery.courierApp.settings.title")}
        title={t(`${ns}.title`)}
        description={t(`${ns}.description`)}
      />

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <CourierPanel className="overflow-hidden lg:col-span-2">
          <CourierPanelHeading
            icon={Car}
            title={t("delivery.courier.dossier.vehicleTitle")}
            meta={
              vehicle ? (
                <Badge tone="neutral">{t(`delivery.statuses.vehicle.${vehicle.type}`)}</Badge>
              ) : undefined
            }
          />
          {vehicle ? (
            <div className="space-y-4 p-4 sm:p-5">
              <CourierFacts
                items={[
                  {
                    label: t("auth.vehicleType"),
                    value: t(`delivery.statuses.vehicle.${vehicle.type}`),
                  },
                  { label: t("auth.vehicleMake"), value: vehicle.make || "—" },
                  { label: t("auth.vehicleModel"), value: vehicle.model || "—" },
                  { label: t("auth.vehiclePlateNumber"), value: vehicle.plateNumber || "—" },
                  {
                    label: t("auth.vehicleCapacityKg"),
                    value: vehicle.capacityKg || "—",
                  },
                  { label: t("auth.vehicleCountryCode"), value: vehicle.countryCode || "—" },
                  {
                    label: t(`${ns}.ownerLabel`),
                    value: vehicle.ownerType ? t(`delivery.ownerTypes.${vehicle.ownerType}`) : "—",
                  },
                  { label: t(`${ns}.ownerNameLabel`), value: vehicle.ownerName || "—" },
                ]}
              />
              <Notice tone="info">{t(`${ns}.changesNote`)}</Notice>
            </div>
          ) : (
            <CourierEmptyState
              icon={Car}
              title={t("delivery.courier.dossier.noVehicle")}
              body={t(`${ns}.noVehicleBody`)}
              action={
                <Button asChild variant="secondary" size="sm">
                  <Link href="/courier/details">{t(`${ns}.detailsAction`)}</Link>
                </Button>
              }
            />
          )}
        </CourierPanel>

        <CourierPanel className="overflow-hidden">
          <CourierPanelHeading
            icon={MapPinned}
            title={t(`${ns}.areasTitle`)}
            meta={
              row.serviceAreas.length > 0 ? (
                <span className="text-xs text-muted-foreground tabular-nums">
                  {row.serviceAreas.length}
                </span>
              ) : undefined
            }
          />
          {row.serviceAreas.length === 0 ? (
            <p className="p-4 text-xs leading-5 text-muted-foreground sm:p-5">
              {t(`${ns}.noAreasBody`)}
            </p>
          ) : (
            <ul className="flex flex-wrap gap-2 p-4 sm:p-5">
              {row.serviceAreas.map((area) => (
                <li
                  key={`${area.region}-${area.district ?? ""}`}
                  className="rounded-full border border-border/70 bg-surface-sunken/45 px-3 py-1.5 text-xs"
                >
                  {area.region}
                  {area.district ? ` · ${area.district}` : ""}
                </li>
              ))}
            </ul>
          )}
        </CourierPanel>

        <CourierPanel className="overflow-hidden">
          <CourierPanelHeading icon={FileText} title={t(`${ns}.papersTitle`)} />
          {vehicleDocuments.length === 0 ? (
            <p className="p-4 text-xs leading-5 text-muted-foreground sm:p-5">
              {t(`${ns}.noPapersBody`)}
            </p>
          ) : (
            <ul className="divide-y divide-border/60">
              {vehicleDocuments.map((document) => (
                <li
                  key={document.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5"
                >
                  <div className="min-w-0">
                    <a
                      href={`/api/delivery/documents/${document.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-medium underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                      {t(`delivery.documentTypes.${document.type}`)}
                    </a>
                    <p className="text-[0.6875rem] text-muted-foreground tabular-nums">
                      {formatDate(document.createdAt)}
                    </p>
                  </div>
                  <Badge tone={documentStatusTone(document.status as DeliveryDocumentStatus)}>
                    {t(DOCUMENT_STATUS_LABEL_KEYS[document.status as DeliveryDocumentStatus])}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
          <div className="border-t border-border/60 p-4 sm:p-5">
            <Button asChild variant="secondary" size="sm" className="w-fit">
              <Link href="/courier/documents">{t(`${ns}.addPaperAction`)}</Link>
            </Button>
          </div>
        </CourierPanel>
      </div>
    </>
  );
}

function VehicleSkeleton() {
  return (
    <div role="status" aria-label="Loading">
      <Skeleton className="h-4 w-28" />
      <Skeleton className="mt-4 h-8 w-56" />
      <div className="mt-5 space-y-4">
        <Skeleton className="h-48 w-full rounded-2xl" />
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-40 w-full rounded-2xl" />
          <Skeleton className="h-40 w-full rounded-2xl" />
        </div>
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  );
}

export const instant = false;
