import type { Metadata } from "next";
import { CalendarDays, CheckCircle2, Wallet } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { formatDeliveryFee } from "@/components/delivery/courier-delivery-card";
import {
  CourierEmptyState,
  CourierPageHeader,
  CourierPanel,
  CourierPanelHeading,
  CourierStatTile,
} from "@/components/delivery/courier-ui";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { decimalToCents } from "@/features/catalog/money";
import { getServerI18n, type ServerI18n } from "@/i18n/server";
import { requireApprovedCourier } from "@/server/auth/guards";
import { getCourierProfileByUser, listCourierShipments } from "@/server/delivery/queries";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.courierApp.earnings.title"),
    description: t("delivery.courierApp.earnings.description"),
    robots: { index: false, follow: false },
  };
}

export default function CourierEarningsPage() {
  return (
    <Suspense fallback={<EarningsSkeleton />}>
      <EarningsContent />
    </Suspense>
  );
}

async function EarningsContent() {
  const [i18n, { actor, courierId }] = await Promise.all([
    getServerI18n(),
    requireApprovedCourier("/courier/earnings"),
  ]);
  const { t } = i18n;
  const [shipments, profile] = await Promise.all([
    listCourierShipments(courierId),
    getCourierProfileByUser(actor.id),
  ]);
  const completed = shipments
    .filter((shipment) => shipment.status === "DELIVERED" && shipment.deliveredAt != null)
    .sort((a, b) => (b.deliveredAt?.getTime() ?? 0) - (a.deliveredAt?.getTime() ?? 0));

  const now = new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfWeek = startOfMonday(now);
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

  const sumWithin = (from: Date | null) => {
    const rows = completed
      .filter((shipment) => shipment.deliveredAt && (!from || shipment.deliveredAt >= from))
      .map((shipment) => ({ fee: shipment.deliveryFee, currency: shipment.currency }));
    return sumFeeRows(rows);
  };

  const todayTotals = sumWithin(startOfDay);
  const weekTotals = sumWithin(startOfWeek);
  const monthTotals = sumWithin(startOfMonth);
  const totalTotals = sumWithin(null);

  return (
    <>
      <CourierPageHeader
        eyebrow={t("delivery.courierApp.earnings.eyebrow")}
        title={t("delivery.courierApp.earnings.title")}
        description={t("delivery.courierApp.earnings.description")}
      />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <CourierStatTile
          icon={Wallet}
          label={t("delivery.courierApp.earnings.total")}
          value={formatTotals(i18n, totalTotals)}
          meta={t("delivery.courierApp.earnings.recentBasis", {
            count: String(completed.length),
          })}
        />
        <CourierStatTile
          icon={CalendarDays}
          label={t("delivery.courierApp.earnings.today")}
          value={formatTotals(i18n, todayTotals)}
          meta={i18n.formatDate(now, { dateStyle: "medium" })}
        />
        <CourierStatTile
          icon={CalendarDays}
          label={t("delivery.courierApp.earnings.week")}
          value={formatTotals(i18n, weekTotals)}
          meta={t("delivery.courierApp.earnings.weekBasis")}
        />
        <CourierStatTile
          icon={CalendarDays}
          label={t("delivery.courierApp.earnings.month")}
          value={formatTotals(i18n, monthTotals)}
          meta={i18n.formatDate(now, { month: "long", year: "numeric" })}
        />
      </div>

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-[1.15fr_0.85fr]">
        <CourierPanel className="overflow-hidden">
          <CourierPanelHeading
            icon={CheckCircle2}
            title={t("delivery.courierApp.earnings.historyTitle")}
            meta={
              <span className="text-xs text-muted-foreground tabular-nums">{completed.length}</span>
            }
          />
          {completed.length === 0 ? (
            <CourierEmptyState
              icon={Wallet}
              title={t("delivery.courierApp.earnings.historyTitle")}
              body={t("delivery.courierApp.earnings.historyEmpty")}
              action={
                <Button asChild variant="secondary" size="sm">
                  <Link href="/courier/deliveries">
                    {t("delivery.courierApp.home.openDeliveries")}
                  </Link>
                </Button>
              }
            />
          ) : (
            <ul className="divide-y divide-border/60">
              {completed.map((shipment) => (
                <li key={shipment.id}>
                  <Link
                    href={`/courier/shipments/${shipment.id}`}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-surface-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset sm:px-5"
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-semibold tracking-wide tabular-nums">
                        {shipment.shipmentNumber}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {shipment.vendor.name} → {shipment.dropoffCity}
                      </p>
                      <p className="mt-1 flex items-center gap-1.5 text-[0.6875rem] text-muted-foreground tabular-nums">
                        <CalendarDays className="size-3.5" aria-hidden="true" />
                        {t("delivery.courierApp.earnings.completedOn")}{" "}
                        {shipment.deliveredAt ? i18n.formatDate(shipment.deliveredAt) : "—"}
                      </p>
                    </div>
                    <span className="text-sm font-semibold tabular-nums">
                      {formatDeliveryFee(shipment.deliveryFee, shipment.currency, i18n.locale)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CourierPanel>

        <div className="space-y-4">
          <CourierPanel className="overflow-hidden">
            <CourierPanelHeading
              icon={Wallet}
              title={t("delivery.courierApp.earnings.methodsTitle")}
            />
            <div className="space-y-3 p-4 sm:p-5">
              {profile && profile.feeCollectionMethods.length > 0 ? (
                <ul className="flex flex-wrap gap-2">
                  {profile.feeCollectionMethods.map((method) => (
                    <li
                      key={method}
                      className="rounded-full border border-border/70 bg-surface-sunken/45 px-3 py-1 text-xs font-medium"
                    >
                      {t(`delivery.fee.methods.${method}`)}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs leading-5 text-muted-foreground">
                  {t("delivery.courierApp.earnings.methodsEmpty")}
                </p>
              )}
              <p className="text-[0.6875rem] leading-4 text-muted-foreground">
                {t("delivery.fee.payDirectNote")}
              </p>
              <Button asChild variant="secondary" size="sm" className="w-full">
                <Link href="/courier/settings/preferences">
                  {t("delivery.courierApp.earnings.methodsEdit")}
                </Link>
              </Button>
            </div>
          </CourierPanel>

          <CourierPanel className="overflow-hidden">
            <CourierPanelHeading
              icon={Wallet}
              title={t("delivery.courierApp.earnings.payoutTitle")}
            />
            <p className="px-4 py-4 text-xs leading-5 text-muted-foreground sm:px-5">
              {t("delivery.courierApp.earnings.payoutEmpty")}
            </p>
          </CourierPanel>
        </div>
      </div>
    </>
  );
}

function startOfMonday(date: Date): Date {
  const day = date.getDay();
  const offset = day === 0 ? 6 : day - 1;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - offset);
}

function formatTotals(i18n: ServerI18n, totals: Map<string, number>): string {
  if (totals.size === 0) return "—";
  return Array.from(totals.entries())
    .map(([currency, cents]) => i18n.formatCurrency(cents, currency))
    .join(" · ");
}

function sumFeeRows(rows: Array<{ fee: { toString(): string }; currency: string }>) {
  const totals = new Map<string, number>();
  for (const row of rows) {
    totals.set(row.currency, (totals.get(row.currency) ?? 0) + decimalToCents(row.fee));
  }
  return totals;
}

function EarningsSkeleton() {
  return (
    <div role="status" aria-label="Loading">
      <Skeleton className="h-8 w-44" />
      <Skeleton className="mt-2 h-4 w-80 max-w-full" />
      <div className="mt-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <Skeleton key={index} className="h-24 w-full rounded-2xl" />
        ))}
      </div>
      <Skeleton className="mt-4 h-64 w-full rounded-2xl" />
      <span className="sr-only">Loading…</span>
    </div>
  );
}

export const instant = false;
