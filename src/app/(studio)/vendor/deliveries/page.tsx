import type { Metadata } from "next";
import {
  ArrowRight,
  CalendarClock,
  CircleAlert,
  ClipboardList,
  Clock3,
  FlaskConical,
  Inbox,
  PackageCheck,
  PackageSearch,
  Truck,
  Users,
} from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { ShipmentStatusBadge } from "@/components/delivery/shipment-status-badge";
import { CourierTabStrip } from "@/components/delivery/courier-ui";
import { StudioPageHead } from "@/components/vendor/studio-page-head";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { decimalToCents, formatMoney } from "@/features/catalog/money";
import {
  paginationHref,
  parseEnumParam,
  parseSearchTerm,
  searchParamValue,
} from "@/features/admin/filters";
import {
  ASSIGNMENT_STATUS_LABEL_KEYS,
  PROVIDER_TYPE_LABEL_KEYS,
  VENDOR_DELIVERY_SHELF_LABEL_KEYS,
  VENDOR_DELIVERY_SHELF_STATUSES,
  VENDOR_DELIVERY_SHELVES,
  assignmentStatusTone,
  vendorDeliveryShelfCounts,
  type VendorDeliveryShelf,
} from "@/features/delivery/status";
import {
  countVendorShipments,
  getVendorDeliveryStats,
  getVendorFeeSummary,
  listVendorAssignments,
  listVendorRecentActivity,
  listVendorShipments,
  VENDOR_SHIPMENT_PAGE_SIZE,
} from "@/server/delivery/queries";
import { requireApprovedVendor } from "@/server/auth/guards";
import { getServerI18n, type ServerI18n } from "@/i18n/server";
import { clampPage, pageCount, parsePage } from "@/lib/utils/pagination";
import type { ShipmentStatus } from "@/generated/prisma/enums";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.seller.title"),
    description: t("delivery.seller.intro"),
    robots: { index: false, follow: false },
  };
}

const SHIPMENT_STATUSES = [
  "PENDING",
  "READY_FOR_PICKUP",
  "ASSIGNED",
  "ACCEPTED",
  "ARRIVED_AT_PICKUP",
  "PICKED_UP",
  "IN_TRANSIT",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "FAILED",
  "RETURNED",
  "CANCELLED",
] as const satisfies readonly ShipmentStatus[];

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** The icon each shelf answers with, kept next to the shelf list it is rendered from. */
const SHELF_ICONS: Record<VendorDeliveryShelf, typeof Truck> = {
  awaiting_assignment: PackageSearch,
  awaiting_pickup: Inbox,
  in_transit: Truck,
  delivered: PackageCheck,
  issues: CircleAlert,
};

function parseDateBound(value: string | undefined, edge: "start" | "end"): Date | undefined {
  if (!value || !DATE_PATTERN.test(value)) return undefined;
  const time = edge === "start" ? "T00:00:00.000Z" : "T23:59:59.999Z";
  const date = new Date(`${value}${time}`);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

export default function VendorDeliveriesPage(props: PageProps<"/vendor/deliveries">) {
  return (
    <Suspense fallback={<DeliveriesSkeleton />}>
      <DeliveriesContent searchParams={props.searchParams} />
    </Suspense>
  );
}

async function DeliveriesContent({
  searchParams,
}: {
  searchParams: PageProps<"/vendor/deliveries">["searchParams"];
}) {
  const [{ t, formatDate }, { vendorId }, params] = await Promise.all([
    getServerI18n(),
    requireApprovedVendor("/vendor/deliveries"),
    searchParams,
  ]);

  const search = parseSearchTerm(params.q);
  const status = parseEnumParam(params.status, SHIPMENT_STATUSES);
  // The shelf is the seller's question ("what is on the road?"); the status select is the precise answer.
  // When both are present the select wins, because it is the narrower of the two.
  const shelf = parseEnumParam(params.shelf, VENDOR_DELIVERY_SHELVES);
  const fromParam = searchParamValue(params.from);
  const toParam = searchParamValue(params.to);
  const from = parseDateBound(fromParam, "start");
  const to = parseDateBound(toParam, "end");
  const requestedPage = parsePage(searchParamValue(params.page));

  const filters = {
    search,
    statuses: status ? [status] : shelf ? [...VENDOR_DELIVERY_SHELF_STATUSES[shelf]] : undefined,
    from,
    to,
  };

  const [stats, total, recentActivity, assignments, fees] = await Promise.all([
    getVendorDeliveryStats(vendorId),
    countVendorShipments(vendorId, filters),
    listVendorRecentActivity(vendorId),
    listVendorAssignments(vendorId),
    getVendorFeeSummary(vendorId),
  ]);

  const pages = pageCount(total, VENDOR_SHIPMENT_PAGE_SIZE);
  const page = clampPage(requestedPage, total, VENDOR_SHIPMENT_PAGE_SIZE);
  const shipments =
    total === 0
      ? []
      : await listVendorShipments(vendorId, {
          ...filters,
          page,
          pageSize: VENDOR_SHIPMENT_PAGE_SIZE,
        });

  const hasFilters = Boolean(search || status || shelf || fromParam || toParam);
  const filterParams = { q: search, status, shelf, from: fromParam, to: toParam };
  const shelfCounts = vendorDeliveryShelfCounts(stats.byStatus);
  const shelfHref = (value?: VendorDeliveryShelf) =>
    paginationHref("/vendor/deliveries", { ...filterParams, status: undefined, shelf: value }, 1);

  return (
    <>
      <StudioPageHead
        title={t("delivery.seller.title")}
        description={t("delivery.seller.intro")}
        action={
          <>
            {process.env.NODE_ENV !== "production" ? (
              <Button asChild variant="secondary" size="sm">
                <Link href="/vendor/deliveries/preview">
                  <FlaskConical className="size-4" aria-hidden="true" />
                  {t("delivery.preview.seller.pageTitle")}
                </Link>
              </Button>
            ) : null}
            <Button asChild variant="secondary" size="sm">
              <Link href="/vendor/couriers">
                <Users className="size-4" aria-hidden="true" />
                {t("delivery.seller.manageCouriers")}
              </Link>
            </Button>
          </>
        }
      />

      {/* Same strip the courier workspace uses, so a seller and a driver read one kind of control. The
          counts are the shelf query itself, which is what the dashboard tiles link to. */}
      <CourierTabStrip
        label={t("delivery.seller.shelvesAria")}
        active={shelf ?? "all"}
        tabs={[
          {
            key: "all",
            href: shelfHref(),
            label: t("delivery.seller.filterAllStatuses"),
            count: stats.total,
            icon: ClipboardList,
          },
          ...VENDOR_DELIVERY_SHELVES.map((value) => ({
            key: value,
            href: shelfHref(value),
            label: t(VENDOR_DELIVERY_SHELF_LABEL_KEYS[value]),
            count: shelfCounts[value],
            icon: SHELF_ICONS[value],
          })),
        ]}
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Kpi label={t("delivery.seller.statsTotal")} value={stats.total} />
        <Kpi
          label={t("delivery.seller.statsPendingFulfillment")}
          value={stats.pendingFulfillment}
        />
        <Kpi
          label={t("delivery.seller.statsAwaitingAssignment")}
          value={stats.awaitingAssignment}
        />
        <Kpi label={t("delivery.seller.statsAssigned")} value={stats.assigned} />
        <Kpi label={t("delivery.seller.statsInTransit")} value={stats.inTransit} />
        <Kpi label={t("delivery.seller.statsDelivered")} value={stats.delivered} />
        <Kpi label={t("delivery.seller.statsFailed")} value={stats.failed} />
      </div>

      <form
        method="get"
        action="/vendor/deliveries"
        className="mt-4 rounded-xl border border-border bg-surface p-4"
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,0.8fr)]">
          <Field label={t("delivery.seller.filterSearch")} htmlFor="delivery-search">
            <Input
              id="delivery-search"
              name="q"
              type="search"
              defaultValue={search ?? ""}
              placeholder={t("delivery.seller.filterSearchPlaceholder")}
              maxLength={80}
            />
          </Field>
          <Field label={t("delivery.seller.filterStatus")} htmlFor="delivery-status">
            <Select id="delivery-status" name="status" defaultValue={status ?? ""}>
              <option value="">{t("delivery.seller.filterAllStatuses")}</option>
              {SHIPMENT_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {t(`delivery.statuses.shipment.${value}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("delivery.seller.filterFrom")} htmlFor="delivery-from">
            <Input
              id="delivery-from"
              name="from"
              type="date"
              defaultValue={fromParam ?? ""}
              max={toParam || undefined}
            />
          </Field>
          <Field label={t("delivery.seller.filterTo")} htmlFor="delivery-to">
            <Input
              id="delivery-to"
              name="to"
              type="date"
              defaultValue={toParam ?? ""}
              min={fromParam || undefined}
            />
          </Field>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button type="submit" size="sm">
            {t("delivery.seller.filterApply")}
          </Button>
          {hasFilters ? (
            <Button asChild variant="secondary" size="sm">
              <Link href="/vendor/deliveries">{t("delivery.seller.filterReset")}</Link>
            </Button>
          ) : null}
          <p className="text-xs text-muted-foreground">
            {t("delivery.seller.resultCount", { count: total })}
          </p>
        </div>
      </form>

      <div className="mt-4">
        {total === 0 ? (
          hasFilters ? (
            <EmptyState
              icon={<PackageSearch className="size-5" aria-hidden="true" />}
              title={t("delivery.seller.noResultsTitle")}
              description={t("delivery.seller.noResultsBody")}
            >
              <Button asChild variant="secondary">
                <Link href="/vendor/deliveries">{t("delivery.seller.filterReset")}</Link>
              </Button>
            </EmptyState>
          ) : (
            <EmptyState
              icon={<Truck className="size-5" aria-hidden="true" />}
              title={t("delivery.seller.emptyTitle")}
              description={t("delivery.seller.emptyBody")}
            >
              <Button asChild variant="secondary">
                <Link href="/vendor/orders">{t("studio.orders")}</Link>
              </Button>
            </EmptyState>
          )
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
            {shipments.map((shipment) => (
              <li key={shipment.id}>
                <ShipmentRow shipment={shipment} i18n={{ t, formatDate }} />
              </li>
            ))}
          </ul>
        )}

        <DeliveryPagedNav
          pathname="/vendor/deliveries"
          params={filterParams}
          page={page}
          pages={pages}
          previousLabel={t("delivery.seller.paginationPrevious")}
          nextLabel={t("delivery.seller.paginationNext")}
          pageLabel={t("delivery.seller.paginationPage", { page, pages })}
          label={t("common.pagination")}
        />
      </div>

      <div className="mt-8 grid items-start gap-4 lg:grid-cols-2">
        <section className="overflow-hidden rounded-xl border border-border bg-surface">
          <div className="flex items-center gap-2 border-b border-border px-4 py-3.5">
            <Clock3 className="size-4 text-muted-foreground" aria-hidden="true" />
            <h2 className="text-[0.8125rem] font-semibold">
              {t("delivery.seller.recentActivityTitle")}
            </h2>
          </div>
          {recentActivity.length === 0 ? (
            <p className="px-4 py-6 text-xs text-muted-foreground">
              {t("delivery.seller.recentActivityEmpty")}
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {recentActivity.map((event) => (
                <li
                  key={event.id}
                  className="flex flex-wrap items-start justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0">
                    <Link
                      href={`/vendor/deliveries/${event.shipment.id}`}
                      className="font-mono text-xs font-medium tabular-nums underline-offset-4 hover:underline"
                    >
                      {event.shipment.shipmentNumber}
                    </Link>
                    <p className="mt-0.5 text-[0.6875rem] text-muted-foreground">
                      {t("delivery.seller.activityOrder", {
                        order: event.shipment.order.orderNumber,
                      })}
                    </p>
                    {event.note ? (
                      <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">
                        {event.note}
                      </p>
                    ) : null}
                  </div>
                  <div className="text-right">
                    <ShipmentStatusBadge status={event.toStatus} t={t} />
                    <p className="mt-1 text-[0.6875rem] text-muted-foreground">
                      {formatDate(event.createdAt)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="overflow-hidden rounded-xl border border-border bg-surface">
          <div className="flex items-center gap-2 border-b border-border px-4 py-3.5">
            <ClipboardList className="size-4 text-muted-foreground" aria-hidden="true" />
            <h2 className="text-[0.8125rem] font-semibold">
              {t("delivery.seller.assignmentActivityTitle")}
            </h2>
          </div>
          {assignments.length === 0 ? (
            <p className="px-4 py-6 text-xs text-muted-foreground">
              {t("delivery.seller.assignmentActivityEmpty")}
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {assignments.map((assignment) => (
                <li
                  key={assignment.id}
                  className="flex flex-wrap items-start justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0">
                    <Link
                      href={`/vendor/deliveries/${assignment.shipment.id}`}
                      className="font-mono text-xs font-medium tabular-nums underline-offset-4 hover:underline"
                    >
                      {assignment.shipment.shipmentNumber}
                    </Link>
                    <p className="mt-0.5 truncate text-[0.6875rem] text-muted-foreground">
                      {assignment.courier?.legalName ??
                        assignment.company?.name ??
                        t("delivery.seller.unassigned")}
                    </p>
                    {assignment.declineReason ? (
                      <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">
                        {t("delivery.seller.assignmentDeclinedReason", {
                          reason: assignment.declineReason,
                        })}
                      </p>
                    ) : null}
                  </div>
                  <div className="text-right">
                    <Badge tone={assignmentStatusTone(assignment.status)}>
                      {t(ASSIGNMENT_STATUS_LABEL_KEYS[assignment.status])}
                    </Badge>
                    <p className="mt-1 text-[0.6875rem] text-muted-foreground">
                      {formatDate(assignment.createdAt)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="mt-4 overflow-hidden rounded-xl border border-border bg-surface">
        <div className="flex items-center gap-2 border-b border-border px-4 py-3.5">
          <CalendarClock className="size-4 text-muted-foreground" aria-hidden="true" />
          <h2 className="text-[0.8125rem] font-semibold">{t("delivery.seller.pricingTitle")}</h2>
        </div>
        <div className="px-4 py-4">
          <p className="text-xs leading-5 text-muted-foreground">
            {t("delivery.seller.pricingIntro")}
          </p>
          {fees.length === 0 ? (
            <p className="mt-3 text-xs text-muted-foreground">
              {t("delivery.seller.pricingEmpty")}
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-border">
              {fees.map((fee) => (
                <li
                  key={fee.currency}
                  className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"
                >
                  <span className="text-muted-foreground">
                    {t("delivery.seller.pricingShipments", {
                      count: fee.shipmentCount,
                      currency: fee.currency,
                    })}
                  </span>
                  <span className="font-medium tabular-nums">
                    {formatMoney(fee.totalFee ? decimalToCents(fee.totalFee) : 0, fee.currency)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-[0.6875rem] leading-5 text-muted-foreground">
            {t("delivery.seller.pricingNote")}
          </p>
        </div>
      </section>
    </>
  );
}

type VendorShipmentRow = Awaited<ReturnType<typeof listVendorShipments>>[number];

function ShipmentRow({
  shipment,
  i18n,
}: {
  shipment: VendorShipmentRow;
  i18n: Pick<ServerI18n, "t" | "formatDate">;
}) {
  const { t, formatDate } = i18n;
  const courier = shipment.assignments[0]?.courier;
  const company = shipment.assignments[0]?.company;

  return (
    <Link
      href={`/vendor/deliveries/${shipment.id}`}
      className="flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-4 transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none sm:px-5"
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-mono text-xs font-medium tabular-nums">{shipment.shipmentNumber}</p>
          <ShipmentStatusBadge status={shipment.status} t={t} />
          <Badge tone="neutral">{t(PROVIDER_TYPE_LABEL_KEYS[shipment.providerType])}</Badge>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          {t("delivery.seller.lineSummary", {
            order: shipment.order.orderNumber,
            buyer: shipment.recipientName,
            date: formatDate(shipment.updatedAt),
          })}
        </p>
        <p className="mt-1 truncate text-xs text-muted-foreground">
          {courier?.legalName ?? company?.name ?? t("delivery.seller.unassigned")}
        </p>
        <p className="mt-1 text-[0.6875rem] text-muted-foreground">
          {t("delivery.seller.rowCreated", { date: formatDate(shipment.createdAt) })}
        </p>
      </div>
      <div className="flex items-center gap-4">
        <p className="text-xs font-medium tabular-nums">
          {formatMoney(decimalToCents(shipment.deliveryFee), shipment.currency)}
        </p>
        <ArrowRight className="size-4 text-muted-foreground" aria-hidden="true" />
      </div>
    </Link>
  );
}

function Kpi({ label, value }: { label: string; value: number | string }) {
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

function DeliveryPagedNav({
  pathname,
  params,
  page,
  pages,
  previousLabel,
  nextLabel,
  pageLabel,
  label,
}: {
  pathname: string;
  params: Record<string, string | undefined>;
  page: number;
  pages: number;
  previousLabel: string;
  nextLabel: string;
  pageLabel: string;
  label: string;
}) {
  if (pages <= 1) return null;

  return (
    <nav
      aria-label={label}
      className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4 py-3"
    >
      <p className="text-xs text-muted-foreground">{pageLabel}</p>
      <div className="flex items-center gap-2">
        {page > 1 ? (
          <Button asChild variant="secondary" size="sm">
            <Link href={paginationHref(pathname, params, page - 1)} rel="prev">
              {previousLabel}
            </Link>
          </Button>
        ) : (
          <Button variant="secondary" size="sm" disabled>
            {previousLabel}
          </Button>
        )}
        {page < pages ? (
          <Button asChild variant="secondary" size="sm">
            <Link href={paginationHref(pathname, params, page + 1)} rel="next">
              {nextLabel}
            </Link>
          </Button>
        ) : (
          <Button variant="secondary" size="sm" disabled>
            {nextLabel}
          </Button>
        )}
      </div>
    </nav>
  );
}

async function DeliveriesSkeleton() {
  const { t } = await getServerI18n();
  return (
    <div role="status" aria-label={t("common.loading")}>
      <Skeleton className="h-7 w-40" />
      <Skeleton className="mt-2 h-3.5 w-72 max-w-full" />
      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {Array.from({ length: 8 }, (_, index) => (
          <Skeleton key={index} className="h-24 w-full rounded-xl" />
        ))}
      </div>
      <Skeleton className="mt-4 h-32 w-full rounded-xl" />
      <Skeleton className="mt-4 h-72 w-full rounded-xl" />
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
