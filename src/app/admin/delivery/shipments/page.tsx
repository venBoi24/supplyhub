import type { Metadata } from "next";
import { Truck } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { ShipmentStatusBadge } from "@/components/delivery/shipment-status-badge";
import { Skeleton } from "@/components/ui/skeleton";
import { requireAdmin } from "@/server/auth/guards";
import { listAdminShipments, type AdminShipmentScope } from "@/server/delivery/queries";
import { getServerI18n, type ServerI18n } from "@/i18n/server";

import { DeliveryNav, Empty, FilterTabs, Section } from "../_ui/panels";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.admin.shipmentsTitle"),
    description: t("delivery.admin.shipmentsIntro"),
    robots: { index: false, follow: false },
  };
}

export default function AdminShipmentsPage(props: PageProps<"/admin/delivery/shipments">) {
  return (
    <Suspense fallback={<ShipmentsSkeleton />}>
      <ShipmentsContent searchParams={props.searchParams} />
    </Suspense>
  );
}

const SCOPES: readonly AdminShipmentScope[] = ["active", "matching", "delivered", "failed", "all"];

const SCOPE_LABEL_KEYS: Record<AdminShipmentScope, string> = {
  active: "delivery.admin.scopeActive",
  matching: "delivery.admin.scopeMatching",
  delivered: "delivery.admin.kpiDelivered",
  failed: "delivery.admin.kpiFailed",
  all: "delivery.admin.scopeAll",
};

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

type ListedShipment = Awaited<ReturnType<typeof listAdminShipments>>[number];

async function ShipmentsContent({
  searchParams,
}: {
  searchParams: PageProps<"/admin/delivery/shipments">["searchParams"];
}) {
  const { t, formatDate } = await getServerI18n();
  await requireAdmin();
  const params = await searchParams;
  const scope = SCOPES.find((value) => value === firstParam(params.scope)) ?? "active";
  const shipments = await listAdminShipments(scope);

  return (
    <div className="px-4 py-6 sm:px-6 lg:px-8">
      <div className="min-w-0">
        <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] sm:text-[1.75rem]">
          {t("delivery.admin.shipmentsTitle")}
        </h1>
        <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground sm:text-[0.8125rem]">
          {t("delivery.admin.shipmentsIntro")}
        </p>
      </div>

      <div className="mt-4">
        <DeliveryNav active="/admin/delivery/shipments" t={t} />
      </div>

      <div className="mt-3">
        <FilterTabs
          label={t("delivery.admin.shipmentScope")}
          links={SCOPES.map((value) => ({
            href:
              value === "active"
                ? "/admin/delivery/shipments"
                : `/admin/delivery/shipments?scope=${value}`,
            label: t(SCOPE_LABEL_KEYS[value]),
            active: value === scope,
          }))}
        />
      </div>

      <div className="mt-3">
        <Section
          icon={Truck}
          title={t("delivery.admin.shipmentCount", { count: shipments.length })}
        >
          {shipments.length === 0 ? (
            <Empty label={t("delivery.admin.emptyShipments")} />
          ) : (
            <ul className="divide-y divide-border">
              {shipments.map((shipment) => (
                <ShipmentRow key={shipment.id} shipment={shipment} t={t} formatDate={formatDate} />
              ))}
            </ul>
          )}
        </Section>
      </div>
    </div>
  );
}

function ShipmentRow({
  shipment,
  t,
  formatDate,
}: {
  shipment: ListedShipment;
  t: ServerI18n["t"];
  formatDate: ServerI18n["formatDate"];
}) {
  const assignment = shipment.assignments[0] ?? null;
  const carrier = assignment?.courier?.legalName ?? assignment?.company?.name ?? null;

  const stamp =
    shipment.status === "DELIVERED"
      ? (shipment.deliveredAt ?? shipment.createdAt)
      : shipment.status === "RETURNED"
        ? (shipment.returnedAt ?? shipment.createdAt)
        : shipment.status === "CANCELLED"
          ? (shipment.cancelledAt ?? shipment.createdAt)
          : shipment.status === "FAILED"
            ? (shipment.failedAt ?? shipment.createdAt)
            : shipment.createdAt;

  const stampKey =
    shipment.status === "DELIVERED"
      ? "deliveredOn"
      : shipment.status === "RETURNED"
        ? "returnedOn"
        : shipment.status === "CANCELLED"
          ? "cancelledOn"
          : shipment.status === "FAILED"
            ? "failedOn"
            : "createdOn";

  return (
    <li className="px-4 py-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <Link
            href={`/admin/delivery/shipments/${shipment.id}`}
            className="rounded-sm font-mono text-xs font-medium tabular-nums underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            {shipment.shipmentNumber}
          </Link>
          <p className="mt-1 text-xs text-muted-foreground">
            {shipment.vendor.name} → {shipment.dropoffCity}
            {shipment.dropoffRegion ? `, ${shipment.dropoffRegion}` : ""}
          </p>
          {shipment.recipientName ? (
            <p className="text-xs text-muted-foreground">
              {t("delivery.admin.recipientLabel")} · {shipment.recipientName}
            </p>
          ) : null}
          <p className="text-xs text-muted-foreground">
            {t("delivery.common.courier")} · {carrier ?? t("delivery.admin.notAssigned")}
          </p>
          {shipment.failureReason ? (
            <p className="mt-1 text-xs text-muted-foreground">
              {t(`delivery.reasons.${shipment.failureReason}`)}
              {shipment.failureNote ? ` · ${shipment.failureNote}` : ""}
            </p>
          ) : null}
        </div>
        <div className="flex flex-col items-end gap-1">
          <ShipmentStatusBadge status={shipment.status} t={t} />
          <p className="text-[0.6875rem] text-muted-foreground">
            {t(`delivery.admin.${stampKey}`, { date: formatDate(stamp) })}
          </p>
        </div>
      </div>
    </li>
  );
}

async function ShipmentsSkeleton() {
  const { t } = await getServerI18n();
  return (
    <div role="status" aria-label={t("common.loading")} className="px-4 py-6 sm:px-6 lg:px-8">
      <Skeleton className="h-4 w-44" />
      <Skeleton className="mt-4 h-7 w-48" />
      <Skeleton className="mt-2 h-3.5 w-80 max-w-full" />
      <Skeleton className="mt-4 h-9 w-full max-w-lg" />
      <Skeleton className="mt-3 h-96 w-full rounded-xl" />
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
