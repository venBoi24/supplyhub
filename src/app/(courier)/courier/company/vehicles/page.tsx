import type { Metadata } from "next";
import { Truck } from "lucide-react";
import { Suspense } from "react";

import { ActionForm } from "@/components/delivery/action-form";
import { Badge } from "@/components/ui/badge";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  assignDriverVehicleAction,
  createVehicleAction,
  updateVehicleAction,
} from "@/features/delivery/actions";
import { VEHICLE_TYPE_LABEL_KEYS } from "@/features/delivery/status";
import { listCompanyDrivers, listCompanyVehicles } from "@/server/delivery/queries";
import { requireApprovedDeliveryCompany } from "@/server/auth/guards";
import { getServerI18n } from "@/i18n/server";

const VEHICLE_TYPES = ["BICYCLE", "MOTORCYCLE", "CAR", "VAN", "TRUCK", "OTHER"] as const;

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.company.vehiclesTitle"),
    description: t("delivery.company.vehiclesIntro"),
    robots: { index: false, follow: false },
  };
}

export default function CompanyVehiclesPage() {
  return (
    <Suspense fallback={<VehiclesSkeleton />}>
      <VehiclesContent />
    </Suspense>
  );
}

async function VehiclesContent() {
  const [{ t }, { companyId }] = await Promise.all([
    getServerI18n(),
    requireApprovedDeliveryCompany("/courier/company/vehicles"),
  ]);
  const [vehicles, drivers] = await Promise.all([
    listCompanyVehicles(companyId),
    listCompanyDrivers(companyId),
  ]);
  const activeDrivers = drivers.filter((driver) => driver.status === "ACTIVE");

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[0.9fr_1.1fr]">
      <section className="overflow-hidden rounded-xl border border-border bg-surface">
        <div className="flex items-center gap-2 border-b border-border px-4 py-3.5">
          <Truck className="size-4 text-muted-foreground" aria-hidden="true" />
          <h2 className="text-[0.8125rem] font-semibold">{t("delivery.company.addVehicle")}</h2>
        </div>
        <div className="px-4 py-4">
          <ActionForm
            action={createVehicleAction}
            submitLabel={t("delivery.company.addVehicleSubmit")}
            pendingLabel={t("delivery.common.saving")}
          >
            <Field label={t("delivery.common.vehicleType")} htmlFor="vehicle-type">
              <Select id="vehicle-type" name="type" required>
                {VEHICLE_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {t(VEHICLE_TYPE_LABEL_KEYS[type])}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t("delivery.common.make")} htmlFor="vehicle-make">
                <Input id="vehicle-make" name="make" maxLength={80} />
              </Field>
              <Field label={t("delivery.common.model")} htmlFor="vehicle-model">
                <Input id="vehicle-model" name="model" maxLength={80} />
              </Field>
            </div>
            <Field label={t("delivery.common.plateNumber")} htmlFor="vehicle-plate">
              <Input id="vehicle-plate" name="plateNumber" maxLength={24} />
            </Field>
            <Field
              label={t("delivery.common.countryCode")}
              htmlFor="vehicle-country"
              hint={t("delivery.common.countryCodeHint")}
            >
              <Input
                id="vehicle-country"
                name="countryCode"
                required
                minLength={2}
                maxLength={2}
                defaultValue="TZ"
              />
            </Field>
          </ActionForm>
        </div>
      </section>

      <section className="overflow-hidden rounded-xl border border-border bg-surface">
        <div className="flex items-center gap-2 border-b border-border px-4 py-3.5">
          <Truck className="size-4 text-muted-foreground" aria-hidden="true" />
          <h2 className="text-[0.8125rem] font-semibold">
            {t("delivery.company.vehicleCount", { count: vehicles.length })}
          </h2>
        </div>
        {vehicles.length === 0 ? (
          <p className="px-4 py-8 text-center text-xs text-muted-foreground">
            {t("delivery.company.noVehicles")}
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {vehicles.map((vehicle) => (
              <li key={vehicle.id} className="px-4 py-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">
                      {t(VEHICLE_TYPE_LABEL_KEYS[vehicle.type])}
                      {vehicle.plateNumber ? ` · ${vehicle.plateNumber}` : ""}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {[vehicle.make, vehicle.model].filter(Boolean).join(" ") || "—"}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {vehicle.courier?.legalName ?? t("delivery.company.noVehicleDriver")}
                    </p>
                  </div>
                  <Badge tone={vehicle.active ? "success" : "neutral"}>
                    {vehicle.active ? t("delivery.common.active") : t("delivery.common.inactive")}
                  </Badge>
                </div>

                <div className="mt-3 grid gap-3 border-t border-border pt-3 sm:grid-cols-2">
                  <ActionForm
                    action={assignDriverVehicleAction}
                    submitLabel={t("delivery.common.assign")}
                    pendingLabel={t("delivery.common.saving")}
                    variant="secondary"
                    hideMessage
                  >
                    <input type="hidden" name="vehicleId" value={vehicle.id} />
                    <Field
                      label={t("delivery.company.chooseDriver")}
                      htmlFor={`vehicle-driver-${vehicle.id}`}
                    >
                      <Select
                        id={`vehicle-driver-${vehicle.id}`}
                        name="courierId"
                        defaultValue={vehicle.courierId ?? ""}
                      >
                        <option value="">{t("delivery.company.unassignedDriver")}</option>
                        {activeDrivers.map((driver) => (
                          <option key={driver.id} value={driver.courier.id}>
                            {driver.courier.legalName}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  </ActionForm>

                  <ActionForm
                    action={updateVehicleAction}
                    submitLabel={t("delivery.common.update")}
                    pendingLabel={t("delivery.common.saving")}
                    variant="secondary"
                    hideMessage
                  >
                    <input type="hidden" name="vehicleId" value={vehicle.id} />
                    <Field
                      label={t("delivery.common.status")}
                      htmlFor={`vehicle-status-${vehicle.id}`}
                    >
                      <Select
                        id={`vehicle-status-${vehicle.id}`}
                        name="active"
                        defaultValue={vehicle.active ? "true" : "false"}
                      >
                        <option value="true">{t("delivery.common.active")}</option>
                        <option value="false">{t("delivery.common.inactive")}</option>
                      </Select>
                    </Field>
                  </ActionForm>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

async function VehiclesSkeleton() {
  const { t } = await getServerI18n();
  return (
    <div role="status" aria-label={t("common.loading")}>
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-80 w-full rounded-xl" />
        <Skeleton className="h-80 w-full rounded-xl" />
      </div>
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
