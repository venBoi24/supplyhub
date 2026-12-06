import type { Metadata } from "next";
import { ClipboardList, Truck, Users } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { ActionForm } from "@/components/delivery/action-form";
import { ShipmentStatusBadge } from "@/components/delivery/shipment-status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  assignCompanyAssignmentAction,
  submitCompanyApplicationAction,
} from "@/features/delivery/actions";
import { ACCOUNT_STATUS_LABEL_KEYS, accountStatusTone } from "@/features/delivery/status";
import {
  getCompanyByUser,
  getCompanyStats,
  listCompanyDrivers,
  listCompanyOffers,
  listCompanyShipments,
} from "@/server/delivery/queries";
import { requireDeliveryCompany } from "@/server/auth/guards";
import { getServerI18n } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.company.title"),
    description: t("delivery.company.intro"),
    robots: { index: false, follow: false },
  };
}

export default function CompanyDashboardPage() {
  return (
    <Suspense fallback={<CompanySkeleton />}>
      <CompanyContent />
    </Suspense>
  );
}

async function CompanyContent() {
  const [{ t, formatDate }, { actor }] = await Promise.all([
    getServerI18n(),
    requireDeliveryCompany("/courier/company"),
  ]);
  const company = await getCompanyByUser(actor.id);
  if (!company) return null;

  if (company.status !== "APPROVED") {
    return (
      <div className="mx-auto max-w-2xl">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-display text-2xl font-semibold tracking-[-0.03em]">{company.name}</h1>
          <Badge tone={accountStatusTone(company.status)}>
            {t(ACCOUNT_STATUS_LABEL_KEYS[company.status])}
          </Badge>
        </div>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          {company.status === "PENDING"
            ? t("delivery.company.pendingBody")
            : t("delivery.company.notApprovedBody")}
        </p>
        {company.reviewNote ? (
          <p className="mt-3 rounded-md border border-border bg-surface px-3.5 py-2.5 text-sm">
            {company.reviewNote}
          </p>
        ) : null}
        <div className="mt-5 rounded-xl border border-border bg-surface p-5">
          <ActionForm
            action={submitCompanyApplicationAction}
            submitLabel={t("delivery.company.resubmit")}
            pendingLabel={t("delivery.common.saving")}
            variant="secondary"
          />
        </div>
      </div>
    );
  }

  const [stats, offers, shipments, drivers] = await Promise.all([
    getCompanyStats(company.id),
    listCompanyOffers(company.id),
    listCompanyShipments(company.id),
    listCompanyDrivers(company.id),
  ]);
  const activeDrivers = drivers.filter((driver) => driver.status === "ACTIVE");

  return (
    <>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] sm:text-[1.75rem]">
              {company.name}
            </h1>
            <Badge tone="success">{t("delivery.statuses.account.APPROVED")}</Badge>
          </div>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground sm:text-[0.8125rem]">
            {t("delivery.company.intro")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="secondary" size="sm">
            <Link href="/courier/company/drivers">
              <Users className="size-4" aria-hidden="true" />
              {t("delivery.nav.drivers")}
            </Link>
          </Button>
          <Button asChild variant="secondary" size="sm">
            <Link href="/courier/company/vehicles">
              <Truck className="size-4" aria-hidden="true" />
              {t("delivery.nav.vehicles")}
            </Link>
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label={t("delivery.company.statsDrivers")} value={stats.activeDrivers} />
        <Kpi label={t("delivery.company.statsVehicles")} value={stats.activeVehicles} />
        <Kpi label={t("delivery.company.statsOffers")} value={stats.offers} />
        <Kpi label={t("delivery.company.statsActive")} value={stats.active} />
      </div>

      <div className="mt-3 grid items-start gap-3 lg:grid-cols-[1.1fr_0.9fr]">
        <section className="overflow-hidden rounded-xl border border-border bg-surface">
          <div className="flex items-center gap-2 border-b border-border px-4 py-3.5">
            <ClipboardList className="size-4 text-muted-foreground" aria-hidden="true" />
            <h2 className="text-[0.8125rem] font-semibold">
              {t("delivery.company.offersHeading", { count: offers.length })}
            </h2>
          </div>
          {offers.length === 0 ? (
            <p className="px-4 py-8 text-center text-xs text-muted-foreground">
              {t("delivery.company.noOffers")}
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {offers.map((offer) => (
                <li key={offer.id} className="px-4 py-4">
                  <p className="font-mono text-xs font-medium tabular-nums">
                    {offer.shipment.shipmentNumber}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {offer.shipment.vendor.name} · {offer.shipment.order.orderNumber}
                  </p>
                  <p className="mt-1 text-xs">
                    {offer.shipment.pickupCity ?? "—"} → {offer.shipment.dropoffCity}
                  </p>
                  {activeDrivers.length > 0 ? (
                    <ActionForm
                      action={assignCompanyAssignmentAction}
                      submitLabel={t("delivery.company.assignDriver")}
                      pendingLabel={t("delivery.common.saving")}
                      className="mt-3"
                    >
                      <input type="hidden" name="assignmentId" value={offer.id} />
                      <Field
                        label={t("delivery.company.chooseDriver")}
                        htmlFor={`driver-${offer.id}`}
                      >
                        <Select id={`driver-${offer.id}`} name="courierId" required>
                          <option value="">{t("delivery.company.chooseDriverPlaceholder")}</option>
                          {activeDrivers.map((driver) => (
                            <option key={driver.id} value={driver.courier.id}>
                              {driver.courier.legalName}
                            </option>
                          ))}
                        </Select>
                      </Field>
                    </ActionForm>
                  ) : (
                    <p className="mt-2 text-xs text-muted-foreground">
                      {t("delivery.company.noActiveDrivers")}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="overflow-hidden rounded-xl border border-border bg-surface">
          <div className="flex items-center gap-2 border-b border-border px-4 py-3.5">
            <Truck className="size-4 text-muted-foreground" aria-hidden="true" />
            <h2 className="text-[0.8125rem] font-semibold">
              {t("delivery.company.shipmentsHeading", { count: shipments.length })}
            </h2>
          </div>
          {shipments.length === 0 ? (
            <p className="px-4 py-8 text-center text-xs text-muted-foreground">
              {t("delivery.company.noShipments")}
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {shipments.map((shipment) => (
                <li key={shipment.id} className="px-4 py-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-mono text-xs font-medium tabular-nums">
                      {shipment.shipmentNumber}
                    </p>
                    <ShipmentStatusBadge status={shipment.status} t={t} />
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {shipment.vendor.name} → {shipment.dropoffCity}
                  </p>
                  <p className="mt-0.5 text-[0.6875rem] text-muted-foreground">
                    {formatDate(shipment.updatedAt)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}

function Kpi({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border border-border bg-surface p-4">
      <p className="font-mono text-[0.625rem] font-medium tracking-[0.08em] text-muted-foreground uppercase">
        {label}
      </p>
      <p className="mt-2 font-display text-[1.75rem] leading-none font-semibold tracking-[-0.03em]">
        {value}
      </p>
    </div>
  );
}

async function CompanySkeleton() {
  const { t } = await getServerI18n();
  return (
    <div role="status" aria-label={t("common.loading")}>
      <Skeleton className="h-7 w-48" />
      <Skeleton className="mt-2 h-3.5 w-72 max-w-full" />
      <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-24 w-full rounded-xl" />
        ))}
      </div>
      <Skeleton className="mt-3 h-72 w-full rounded-xl" />
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
