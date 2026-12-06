import type { Metadata } from "next";
import { UserPlus, Users } from "lucide-react";
import { Suspense } from "react";

import { ActionForm } from "@/components/delivery/action-form";
import { Badge } from "@/components/ui/badge";
import { Field } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  inviteDriverAction,
  setDriverAvailabilityAction,
  setDriverStatusAction,
} from "@/features/delivery/actions";
import {
  AVAILABILITY_LABEL_KEYS,
  DRIVER_STATUS_LABEL_KEYS,
  driverStatusTone,
} from "@/features/delivery/status";
import { listAvailableDriversForCompany, listCompanyDrivers } from "@/server/delivery/queries";
import { requireApprovedDeliveryCompany } from "@/server/auth/guards";
import { getServerI18n } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.company.driversTitle"),
    description: t("delivery.company.driversIntro"),
    robots: { index: false, follow: false },
  };
}

export default function CompanyDriversPage() {
  return (
    <Suspense fallback={<DriversSkeleton />}>
      <DriversContent />
    </Suspense>
  );
}

async function DriversContent() {
  const [{ t, formatDate }, { companyId }] = await Promise.all([
    getServerI18n(),
    requireApprovedDeliveryCompany("/courier/company/drivers"),
  ]);
  const [drivers, available] = await Promise.all([
    listCompanyDrivers(companyId),
    listAvailableDriversForCompany(companyId),
  ]);

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[0.9fr_1.1fr]">
      <section className="overflow-hidden rounded-xl border border-border bg-surface">
        <div className="flex items-center gap-2 border-b border-border px-4 py-3.5">
          <UserPlus className="size-4 text-muted-foreground" aria-hidden="true" />
          <h2 className="text-[0.8125rem] font-semibold">{t("delivery.company.inviteDriver")}</h2>
        </div>
        <div className="px-4 py-4">
          <p className="mb-3 text-xs leading-5 text-muted-foreground">
            {t("delivery.company.inviteHint")}
          </p>
          {available.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {t("delivery.company.noAvailableDrivers")}
            </p>
          ) : (
            <ActionForm
              action={inviteDriverAction}
              submitLabel={t("delivery.company.inviteSubmit")}
              pendingLabel={t("delivery.common.saving")}
            >
              <Field label={t("delivery.company.chooseDriver")} htmlFor="invite-driver">
                <Select id="invite-driver" name="courierId" required>
                  <option value="">{t("delivery.company.chooseDriverPlaceholder")}</option>
                  {available.map((courier) => (
                    <option key={courier.id} value={courier.id}>
                      {courier.legalName} · {courier.region}
                    </option>
                  ))}
                </Select>
              </Field>
            </ActionForm>
          )}
        </div>
      </section>

      <section className="overflow-hidden rounded-xl border border-border bg-surface">
        <div className="flex items-center gap-2 border-b border-border px-4 py-3.5">
          <Users className="size-4 text-muted-foreground" aria-hidden="true" />
          <h2 className="text-[0.8125rem] font-semibold">
            {t("delivery.company.driverCount", { count: drivers.length })}
          </h2>
        </div>
        {drivers.length === 0 ? (
          <p className="px-4 py-8 text-center text-xs text-muted-foreground">
            {t("delivery.company.noDrivers")}
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {drivers.map((driver) => (
              <li key={driver.id} className="px-4 py-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{driver.courier.legalName}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {driver.courier.user.email} · {driver.courier.phone}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {driver.courier.region}
                      {driver.courier.district ? `, ${driver.courier.district}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={driverStatusTone(driver.status)}>
                      {t(DRIVER_STATUS_LABEL_KEYS[driver.status])}
                    </Badge>
                    <Badge tone="neutral">
                      {t(AVAILABILITY_LABEL_KEYS[driver.courier.availability])}
                    </Badge>
                  </div>
                </div>
                <p className="mt-1 text-[0.6875rem] text-muted-foreground">
                  {t("delivery.seller.addedOn", { date: formatDate(driver.invitedAt) })}
                </p>

                <div className="mt-3 grid gap-3 border-t border-border pt-3 sm:grid-cols-2">
                  <ActionForm
                    action={setDriverStatusAction}
                    submitLabel={t("delivery.common.save")}
                    pendingLabel={t("delivery.common.saving")}
                    variant="secondary"
                    hideMessage
                  >
                    <input type="hidden" name="driverId" value={driver.id} />
                    <Field
                      label={t("delivery.common.status")}
                      htmlFor={`driver-status-${driver.id}`}
                    >
                      <Select
                        id={`driver-status-${driver.id}`}
                        name="status"
                        defaultValue={driver.status}
                      >
                        <option value="INVITED">{t("delivery.statuses.driver.INVITED")}</option>
                        <option value="ACTIVE">{t("delivery.statuses.driver.ACTIVE")}</option>
                        <option value="SUSPENDED">{t("delivery.statuses.driver.SUSPENDED")}</option>
                        <option value="REMOVED">{t("delivery.statuses.driver.REMOVED")}</option>
                      </Select>
                    </Field>
                  </ActionForm>

                  <ActionForm
                    action={setDriverAvailabilityAction}
                    submitLabel={t("delivery.common.update")}
                    pendingLabel={t("delivery.common.saving")}
                    variant="secondary"
                    hideMessage
                  >
                    <input type="hidden" name="courierId" value={driver.courier.id} />
                    <Field
                      label={t("delivery.common.availability")}
                      htmlFor={`driver-availability-${driver.id}`}
                    >
                      <Select
                        id={`driver-availability-${driver.id}`}
                        name="availability"
                        defaultValue={driver.courier.availability}
                      >
                        <option value="OFFLINE">
                          {t("delivery.statuses.availability.OFFLINE")}
                        </option>
                        <option value="ONLINE">{t("delivery.statuses.availability.ONLINE")}</option>
                        <option value="ON_DELIVERY">
                          {t("delivery.statuses.availability.ON_DELIVERY")}
                        </option>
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

async function DriversSkeleton() {
  const { t } = await getServerI18n();
  return (
    <div role="status" aria-label={t("common.loading")}>
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-64 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
