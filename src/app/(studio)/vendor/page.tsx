import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import { OrderStatusPill } from "@/components/vendor/order-status-pill";
import { StudioActionQueue } from "@/components/vendor/studio-action-queue";
import { StudioKpiTile, type StudioKpiDelta } from "@/components/vendor/studio-kpi-tile";
import { StudioPageHead } from "@/components/vendor/studio-page-head";
import { StudioPanel } from "@/components/vendor/studio-panel";
import { StudioDeliveryActivity } from "@/components/vendor/studio-delivery-activity";
import { StudioDeskStrip, type StudioDeskCell } from "@/components/vendor/studio-desk-strip";
import { StudioRecentListings } from "@/components/vendor/studio-recent-listings";
import { StudioSetupPanel } from "@/components/vendor/studio-setup-panel";
import { StudioShopCard } from "@/components/vendor/studio-shop-card";
import { StudioTrendPanel, type StudioTrendBar } from "@/components/vendor/studio-trend-panel";
import { VendorAppealForm } from "@/components/vendors/vendor-appeal-form";
import { VendorStatusBadge } from "@/components/vendors/vendor-status-badge";
import { decimalToCents } from "@/features/catalog/money";
import { getStudioProductStats, listVendorProducts } from "@/features/catalog/vendor-queries";
import { vendorDeliveryShelfCounts } from "@/features/delivery/status";
import { getVendorDeliveryStats, listVendorRecentActivity } from "@/server/delivery/queries";
import { CircleAlert, Inbox, PackageCheck, ShoppingBag, Truck } from "lucide-react";
import { listVendorOrders } from "@/features/checkout/vendor-operations";
import {
  axisLabelIndexes,
  parseTrendWindow,
  percentChange,
  peakBucket,
  previousTrendBuckets,
  previousWindowRange,
  summarizeTrend,
  totalOf,
  trendBuckets,
  TREND_WINDOWS,
} from "@/features/vendors/overview";
import {
  countVendorOrdersByStatus,
  getVendorOverviewSeries,
} from "@/features/vendors/overview-queries";
import { getVendorForOwner } from "@/features/vendors/queries";
import { needsResubmission } from "@/features/vendors/verification";
import { getServerI18n } from "@/i18n/server";
import { initialsFor } from "@/lib/utils/initials";
import { requireActor } from "@/server/auth/guards";
import { canApplyForVendor } from "@/server/auth/policies";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("studio.title"),
    description: t("studio.overviewDescription"),
    robots: { index: false, follow: false },
  };
}

function searchParamValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** The owner's shop row, with the gate above already having proved it exists. */
type VendorRecord = NonNullable<Awaited<ReturnType<typeof getVendorForOwner>>>;

export default function VendorWorkspacePage({ searchParams }: PageProps<"/vendor">) {
  return (
    <Suspense fallback={<VendorSkeleton />}>
      <VendorContent searchParams={searchParams} />
    </Suspense>
  );
}

async function VendorContent({
  searchParams,
}: {
  searchParams: PageProps<"/vendor">["searchParams"];
}) {
  const { t, formatDate, formatNumber, formatCurrency } = await getServerI18n();
  const actor = await requireActor("/vendor");
  const [params, vendor] = await Promise.all([searchParams, getVendorForOwner(actor.id)]);

  if (!vendor) {
    if (actor.role === "ADMIN") {
      redirect("/admin/vendors");
    }

    redirect(canApplyForVendor(actor) ? "/vendor/onboarding" : "/account?denied=vendor");
  }

  // A seller still walking the four steps has no dashboard yet; the onboarding router
  // decides which step to show.
  if (vendor.status === "ONBOARDING") {
    redirect("/vendor/onboarding");
  }

  // Approval of the shop and approval of the identity documents are one gate here: an admin
  // can approve one and not the other, and neither alone is enough to trade. A seller whose pack is
  // in review, or who was asked for a clearer capture, still gets the studio — read-only, because
  // every action behind these pages checks the approval again on the server.
  const canTrade = vendor.status === "APPROVED" && vendor.verificationStatus === "APPROVED";

  const submitted = searchParamValue(params.submitted) === "1";
  const appealRequested = searchParamValue(params.appeal) === "1";

  if (!canTrade) {
    const awaitingVerification = vendor.status === "APPROVED";
    const resubmission = needsResubmission(vendor);
    const awaitingReview = vendor.status === "PENDING";
    // Everything that is still moving through review — including a refusal the seller is appealing —
    // keeps its read-only studio, because the seller's own listings and orders are theirs to look at.
    // A suspended shop is the one exception: the suspension is the only thing that must be read
    // first, and its studio pages refuse the read too, so linking to them would be a dead end.
    const readOnlyStudio = vendor.status !== "SUSPENDED";

    return (
      <>
        <StudioPageHead
          title={
            awaitingReview
              ? t("studio.reviewInProgressTitle")
              : resubmission
                ? t("studio.resubmissionTitle")
                : awaitingVerification
                  ? t("studio.verificationRequiredTitle")
                  : vendor.status === "REJECTED"
                    ? t("studio.applicationNotApproved")
                    : t("studio.studioSuspended")
          }
          description={
            awaitingReview || resubmission
              ? t("studio.readOnlyStudioNote")
              : t("studio.applicationStatusDescription")
          }
          action={<VendorStatusBadge status={vendor.status} className="rounded-full" />}
        />

        {submitted ? (
          <Notice tone="success" className="mb-4">
            {t("studio.submittedNotice")}
          </Notice>
        ) : null}

        {appealRequested && vendor.status === "REJECTED" ? (
          <Notice tone="info" className="mb-4">
            {t("studio.appealNotice")}
          </Notice>
        ) : null}

        {awaitingReview || resubmission ? (
          <section className="mb-6 rounded-xl border border-border bg-surface p-6 sm:p-8">
            <h2 className="font-display text-xl font-medium tracking-[-0.02em]">
              {resubmission ? t("studio.resubmissionBody") : t("studio.reviewInProgressBody")}
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              {resubmission
                ? t("studio.onboarding.resubmissionRequired")
                : t("studio.reviewInProgressIntro")}
            </p>
            {vendor.reviewNote ? (
              <div className="mt-6 border-t border-border pt-6">
                <p className="eyebrow text-muted-foreground">{t("studio.reviewerNote")}</p>
                <p className="mt-2 max-w-2xl text-sm leading-6 whitespace-pre-line">
                  {vendor.reviewNote}
                </p>
              </div>
            ) : null}
            <div className="mt-6 flex flex-wrap gap-3 border-t border-border pt-6">
              <Link
                href={
                  resubmission ? "/vendor/onboarding/verification" : "/vendor/onboarding/review"
                }
                className="text-accent-ink hover:bg-accent-strong inline-flex h-10 items-center justify-center rounded-md bg-accent px-4 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
              >
                {resubmission ? t("studio.verificationRequiredCta") : t("studio.viewReviewStatus")}
              </Link>
              <Link
                href="/vendor/settings"
                className="inline-flex h-10 items-center justify-center rounded-md border border-border px-4 text-sm font-medium transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
              >
                {t("studio.overviewShopLink")}
              </Link>
            </div>
          </section>
        ) : null}

        {awaitingVerification ? (
          <section className="rounded-xl border border-border bg-surface p-6 sm:p-8">
            <h2 className="font-display text-xl font-medium tracking-[-0.02em]">
              {t("studio.verificationRequiredBody")}
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              {t("studio.verificationRequiredIntro")}
            </p>
            {vendor.reviewNote ? (
              <div className="mt-6 border-t border-border pt-6">
                <p className="eyebrow text-muted-foreground">{t("studio.reviewerNote")}</p>
                <p className="mt-2 max-w-2xl text-sm leading-6 whitespace-pre-line">
                  {vendor.reviewNote}
                </p>
              </div>
            ) : null}
            <Link
              href="/vendor/onboarding/verification"
              className="text-accent-ink hover:bg-accent-strong mt-6 inline-flex h-10 items-center justify-center rounded-md bg-accent px-4 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
            >
              {t("studio.verificationRequiredCta")}
            </Link>
          </section>
        ) : null}

        {vendor.status === "REJECTED" ? (
          <section
            id="appeal"
            className="scroll-mt-8 rounded-xl border border-border bg-surface p-6 sm:p-8"
          >
            <Notice tone="danger">{t("studio.notApprovedNotice")}</Notice>
            <h2 className="mt-6 font-display text-xl font-medium tracking-[-0.02em]">
              {t("studio.whatNext")}
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              {t("studio.whatNextBody")}
            </p>
            <div className="mt-6 border-t border-border pt-6">
              <p className="eyebrow text-muted-foreground">{t("studio.reviewerNote")}</p>
              <p className="mt-2 max-w-2xl text-sm leading-6">
                {vendor.reviewNote || t("studio.noReviewNote")}
              </p>
              {vendor.reviewedAt ? (
                <p className="mt-3 text-xs text-muted-foreground">
                  {t("studio.reviewedOn", { date: formatDate(vendor.reviewedAt) })}
                </p>
              ) : null}
            </div>
            {vendor.appealedAt ? (
              <div className="mt-6 border-t border-border pt-6">
                <p className="eyebrow text-muted-foreground">{t("studio.appealSubmitted")}</p>
                <p className="mt-2 text-sm leading-6 whitespace-pre-line">{vendor.appealReason}</p>
                {vendor.appealReviewedAt ? (
                  <p className="mt-3 text-sm leading-6" role="status">
                    {vendor.appealReviewNote || t("studio.appealRejectionStands")}
                  </p>
                ) : (
                  <p className="mt-3 text-sm text-muted-foreground" role="status">
                    {t("studio.appealAwaiting")}
                  </p>
                )}
              </div>
            ) : (
              <VendorAppealForm />
            )}
          </section>
        ) : null}

        {vendor.status === "SUSPENDED" ? (
          <section className="rounded-xl border border-border bg-surface p-6 sm:p-8">
            <Notice tone="danger">{t("studio.suspendedNotice")}</Notice>
            <p className="mt-4 max-w-2xl text-sm leading-6 text-muted-foreground">
              {t("studio.suspendedBody")}
            </p>
          </section>
        ) : null}

        {/* The studio a seller who cannot trade yet is allowed to look at: their own listings,
            their own orders, nothing they can change. */}
        {readOnlyStudio ? (
          <VendorDashboard
            vendor={vendor}
            window={parseTrendWindow(searchParamValue(params.window))}
            canTrade={false}
            t={t}
            formatDate={formatDate}
            formatNumber={formatNumber}
            formatCurrency={formatCurrency}
          />
        ) : null}

        {/* The read-only dashboard below already ends with this line; a suspended shop, which sees
            no dashboard at all, still needs it. */}
        {readOnlyStudio ? null : (
          <p className="mt-8 border-t border-border pt-5 text-xs text-muted-foreground">
            {t("studio.accountSettingsBefore")}{" "}
            <Link
              href="/account"
              className="rounded-sm font-medium text-accent underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
            >
              {t("studio.accountPageLink")}
            </Link>
            .
          </p>
        )}
      </>
    );
  }

  return (
    <VendorDashboard
      vendor={vendor}
      window={parseTrendWindow(searchParamValue(params.window))}
      canTrade
      t={t}
      formatDate={formatDate}
      formatNumber={formatNumber}
      formatCurrency={formatCurrency}
    />
  );
}

/**
 * The approved seller's dashboard.
 *
 * Split out of `VendorContent` because the two halves of this route have nothing in common: the
 * gate above decides what a seller who cannot trade yet is told, and everything here is the trading
 * view. Both still run on the server so no figure reaches the browser before it is authorised.
 */
async function VendorDashboard({
  vendor,
  window: trendWindow,
  canTrade,
  t,
  formatDate,
  formatNumber,
  formatCurrency,
}: {
  vendor: VendorRecord;
  window: ReturnType<typeof parseTrendWindow>;
  /** False while a seller is waiting on a decision: the numbers are theirs, the actions are not. */
  canTrade: boolean;
  t: Awaited<ReturnType<typeof getServerI18n>>["t"];
  formatDate: Awaited<ReturnType<typeof getServerI18n>>["formatDate"];
  formatNumber: Awaited<ReturnType<typeof getServerI18n>>["formatNumber"];
  formatCurrency: Awaited<ReturnType<typeof getServerI18n>>["formatCurrency"];
}) {
  const [products, stats, orders, series, orderCounts, delivery, activity] = await Promise.all([
    listVendorProducts(vendor.id),
    getStudioProductStats(vendor.id),
    listVendorOrders(vendor.id),
    // One read covers both windows: the query starts where the comparison period starts, and the
    // rows are split by date afterwards.
    getVendorOverviewSeries(vendor.id, previousWindowRange(trendWindow).from),
    countVendorOrdersByStatus(vendor.id),
    getVendorDeliveryStats(vendor.id),
    listVendorRecentActivity(vendor.id, 6),
  ]);

  const shelves = vendorDeliveryShelfCounts(delivery.byStatus);
  const deskCells: StudioDeskCell[] = [
    {
      key: "newOrders",
      labelKey: "studio.desk.newOrders",
      count: orderCounts.newOrders,
      href: "/vendor/orders?status=UNPAID",
      icon: ShoppingBag,
      tone: "attention",
    },
    {
      key: "awaitingPickup",
      labelKey: "studio.desk.awaitingPickup",
      count: shelves.awaiting_pickup,
      href: "/vendor/deliveries?shelf=awaiting_pickup",
      icon: Inbox,
      tone: "attention",
    },
    {
      key: "inTransit",
      labelKey: "studio.desk.inTransit",
      count: shelves.in_transit,
      href: "/vendor/deliveries?shelf=in_transit",
      icon: Truck,
      tone: "counted",
    },
    {
      key: "delivered",
      labelKey: "studio.desk.delivered",
      count: shelves.delivered,
      href: "/vendor/deliveries?shelf=delivered",
      icon: PackageCheck,
      tone: "good",
    },
    {
      key: "issues",
      labelKey: "studio.desk.issues",
      count: shelves.issues,
      href: "/vendor/deliveries?shelf=issues",
      icon: CircleAlert,
      tone: "problem",
    },
  ];

  const now = new Date();
  const buckets = trendBuckets(trendWindow, now);
  const windowStart = buckets[0]!.start;
  const currentRows = series.rows.filter((row) => row.at >= windowStart);
  const previousRows = series.rows.filter((row) => row.at < windowStart);
  const totals = summarizeTrend(currentRows, buckets);
  const previousTotals = summarizeTrend(previousRows, previousTrendBuckets(trendWindow, now));
  const current = totalOf(totals);
  const previous = totalOf(previousTotals);
  const peak = peakBucket(totals);
  const currency = series.currency;
  const money = (cents: number) => formatCurrency(cents, currency);
  const windowLabel = t(`studio.trend.window.${trendWindow}`);
  const recentOrders = orders.slice(0, 5);
  const departmentCount = new Set(products.map((product) => product.categoryName)).size;
  const location =
    vendor.location?.trim() ||
    [vendor.address, vendor.street, vendor.city].filter(Boolean).join(", ") ||
    null;
  const profileReady =
    Boolean((vendor.story ?? vendor.description) && vendor.departments.length) &&
    vendor.latitude !== null &&
    vendor.longitude !== null;

  const delta = (
    next: number,
    before: number,
    upLabel: string,
    downLabel: string,
  ): StudioKpiDelta => {
    const percent = percentChange(next, before);

    return {
      percent,
      valueLabel: `${Math.abs(percent ?? 0)}%`,
      upLabel,
      downLabel,
      flatLabel: t("studio.kpi.flat"),
      newLabel: t("studio.kpi.new"),
      compareLabel: t("studio.kpi.compare", { window: windowLabel }),
    };
  };

  const labelledIndexes = new Set(axisLabelIndexes(totals.length));
  const bars: StudioTrendBar[] = totals.map((total, index) => {
    const day = formatDate(total.start, { day: "numeric", month: "short" });

    return {
      key: total.start.toISOString(),
      salesCents: total.salesCents,
      orders: total.orders,
      isPeak: peak ? peak.start.getTime() === total.start.getTime() : false,
      axisLabel: labelledIndexes.has(index) ? day : null,
      ariaLabel: t("studio.trend.barAria", {
        date: day,
        sales: money(total.salesCents),
        orders: formatNumber(total.orders),
      }),
    };
  });

  const bucketUnit = trendWindow === "90d" ? t("studio.trend.unitWeek") : t("studio.trend.unitDay");

  return (
    <>
      {canTrade ? (
        <StudioPageHead
          title={t("studio.overview")}
          description={t("studio.overviewDescription")}
          action={
            /* The header carries "Add object" at every page already, so the overview does not repeat it. */
            <Link
              href="/vendor/settings"
              className="inline-flex h-10 items-center gap-1.5 rounded-md border border-border bg-surface px-3.5 text-sm font-medium transition-colors hover:border-border-strong hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
            >
              {t("studio.overviewShopLink")}
            </Link>
          }
        />
      ) : null}

      {canTrade ? null : (
        <Notice tone="warning" className="mb-4">
          {t("studio.publishingLocked")}
        </Notice>
      )}

      <StudioSetupPanel
        hasCompany={Boolean(vendor.companyName)}
        hasShop={Boolean(vendor.slug)}
        hasVerification={vendor.verificationStatus === "APPROVED"}
        hasProducts={stats.total > 0}
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <StudioKpiTile
          label={t("studio.kpi.sales")}
          value={money(current.salesCents)}
          note={t("studio.kpi.salesNote", { window: windowLabel })}
          delta={delta(
            current.salesCents,
            previous.salesCents,
            t("studio.kpi.up"),
            t("studio.kpi.down"),
          )}
          spark={totals.slice(-14).map((total) => total.salesCents)}
          sparkAriaLabel={t("studio.kpi.salesSpark", { window: windowLabel })}
          meta={
            current.orders > 0
              ? [
                  {
                    label: t("studio.kpi.metaAvgOrder"),
                    value: money(Math.round(current.salesCents / current.orders)),
                  },
                ]
              : undefined
          }
          href="/vendor/receipts"
        />
        <StudioKpiTile
          label={t("studio.kpi.orders")}
          value={formatNumber(current.orders)}
          note={t("studio.kpi.ordersNote")}
          delta={delta(current.orders, previous.orders, t("studio.kpi.up"), t("studio.kpi.down"))}
          spark={totals.slice(-14).map((total) => total.orders)}
          sparkAriaLabel={t("studio.kpi.ordersSpark", { window: windowLabel })}
          meta={[{ label: t("studio.kpi.metaOpen"), value: formatNumber(series.openOrders) }]}
          href="/vendor/orders"
        />
        <StudioKpiTile
          label={t("studio.kpi.listings")}
          value={formatNumber(stats.total)}
          note={
            departmentCount > 0
              ? t("studio.kpi.listingsDepartments", { count: formatNumber(departmentCount) })
              : t("studio.kpi.listingsEmpty")
          }
          meta={
            stats.total > 0
              ? [
                  { label: t("studio.kpi.metaLive"), value: formatNumber(stats.published) },
                  { label: t("studio.kpi.metaDrafts"), value: formatNumber(stats.drafts) },
                  { label: t("studio.kpi.metaLowStock"), value: formatNumber(stats.lowStock) },
                ]
              : undefined
          }
          href="/vendor/products"
        />
      </div>

      <div className="mt-3">
        <StudioDeskStrip cells={deskCells} />
      </div>

      <div className="mt-3 grid items-start gap-3 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-3">
          <StudioTrendPanel
            eyebrow={t("studio.trend.eyebrow")}
            title={t("studio.trend.title", { window: windowLabel })}
            bars={bars}
            legendSalesLabel={t("studio.trend.legendSales")}
            legendOrdersLabel={t("studio.trend.legendOrders")}
            periodAriaLabel={t("studio.trend.periodAria")}
            periods={TREND_WINDOWS.map((option) => ({
              href: option === trendWindow ? "/vendor" : `/vendor?window=${option}`,
              label: t(`studio.trend.window.${option}`),
              current: option === trendWindow,
            }))}
            summary={[
              { label: t("studio.trend.summarySales"), value: money(current.salesCents) },
              {
                label: t("studio.trend.summaryOrders"),
                value: formatNumber(current.orders),
              },
              {
                label: t("studio.trend.summaryBest"),
                value: peak
                  ? `${formatDate(peak.start, { day: "numeric", month: "short" })} · ${money(peak.salesCents)}`
                  : "—",
              },
              {
                label: t("studio.trend.summaryAverage", { unit: bucketUnit }),
                value: money(Math.round(current.salesCents / buckets.length)),
              },
            ]}
            empty={
              current.orders === 0
                ? {
                    title: t("studio.trend.emptyTitle", { window: windowLabel }),
                    body: t("studio.trend.emptyBody"),
                    action: (
                      <Link
                        href="/vendor/products"
                        className="inline-flex h-9 items-center rounded-md border border-border bg-surface px-3.5 text-[0.8125rem] font-medium transition-colors hover:border-border-strong hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none"
                      >
                        {t("studio.trend.emptyAction")}
                      </Link>
                    ),
                  }
                : null
            }
            footnote={
              <>
                <span>{t("studio.trend.seriesNote")}</span>
                {series.otherCurrencyLines > 0 ? (
                  <span className="mt-1 block">
                    {t("studio.trend.otherCurrency", {
                      count: formatNumber(series.otherCurrencyLines),
                    })}
                  </span>
                ) : null}
              </>
            }
          />

          <StudioPanel
            id="studio-recent-orders-heading"
            eyebrow={t("studio.recentOrdersEyebrow")}
            title={t("studio.recentOrders")}
            bodyClassName="p-0"
            action={
              <Link
                href="/vendor/orders"
                className="rounded-sm text-xs text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none"
              >
                {t("common.viewAll")}
              </Link>
            }
          >
            {recentOrders.length === 0 ? (
              <p className="px-4 py-10 text-center text-xs text-muted-foreground">
                {t("studio.noOrders")}
              </p>
            ) : (
              <>
                {/* Phones: stacked rows that wrap in place — no horizontal scrolling. */}
                <ul className="divide-y divide-border sm:hidden">
                  {recentOrders.map((order) => (
                    <li key={order.id}>
                      <Link
                        href={`/vendor/orders/${order.id}`}
                        className="block px-4 py-3 transition-colors hover:bg-surface-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <span className="min-w-0 font-mono text-xs break-all tabular-nums">
                            {order.order.orderNumber}
                          </span>
                          <OrderStatusPill status={order.status} />
                        </div>
                        <div className="mt-1.5 flex items-start justify-between gap-3 text-xs">
                          <span className="min-w-0 break-words text-muted-foreground">
                            {order.order.recipientName}
                          </span>
                          <span className="shrink-0 font-mono tabular-nums">
                            {formatCurrency(decimalToCents(order.subtotal), order.currency)}
                          </span>
                        </div>
                        <p className="mt-1 text-[0.6563rem] text-muted-foreground">
                          {formatDate(order.createdAt)}
                        </p>
                      </Link>
                    </li>
                  ))}
                </ul>
                <div className="scroll-x hidden sm:block">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="border-b border-border bg-surface-muted/60">
                        <th className="px-4 py-2 font-mono text-[0.5625rem] font-medium tracking-[0.1em] text-muted-foreground uppercase">
                          {t("studio.order")}
                        </th>
                        <th className="px-4 py-2 font-mono text-[0.5625rem] font-medium tracking-[0.1em] text-muted-foreground uppercase">
                          {t("studio.buyer")}
                        </th>
                        <th className="px-4 py-2 font-mono text-[0.5625rem] font-medium tracking-[0.1em] text-muted-foreground uppercase">
                          {t("studio.placedLabel")}
                        </th>
                        <th className="px-4 py-2 font-mono text-[0.5625rem] font-medium tracking-[0.1em] text-muted-foreground uppercase">
                          {t("common.total")}
                        </th>
                        <th className="px-4 py-2 font-mono text-[0.5625rem] font-medium tracking-[0.1em] text-muted-foreground uppercase">
                          {t("common.status")}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {recentOrders.map((order) => (
                        <tr key={order.id} className="border-b border-border last:border-b-0">
                          <td className="px-4 py-2.5 font-mono text-xs tabular-nums">
                            <Link
                              href={`/vendor/orders/${order.id}`}
                              className="rounded-sm text-accent underline-offset-4 transition-colors hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none"
                            >
                              {order.order.orderNumber}
                            </Link>
                          </td>
                          <td className="max-w-[16rem] truncate px-4 py-2.5 text-xs">
                            {order.order.recipientName}
                          </td>
                          <td className="px-4 py-2.5 text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                            {formatDate(order.createdAt)}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-xs tabular-nums">
                            {formatCurrency(decimalToCents(order.subtotal), order.currency)}
                          </td>
                          <td className="px-4 py-2.5">
                            <OrderStatusPill status={order.status} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </StudioPanel>

          <StudioDeliveryActivity events={activity} />

          <StudioRecentListings products={products} />
        </div>

        <div className="flex min-w-0 flex-col gap-3">
          <StudioActionQueue
            openOrders={series.openOrders}
            pendingReview={stats.pendingReview}
            lowStock={stats.lowStock}
            drafts={stats.drafts}
            profileIncomplete={!profileReady}
          />

          <StudioShopCard
            name={vendor.name}
            monogram={vendor.monogram ?? initialsFor(vendor.name)}
            slug={vendor.slug}
            status={vendor.status}
            verificationStatus={vendor.verificationStatus}
            location={location}
            discipline={vendor.discipline?.trim() || null}
            publishedListings={stats.published}
          />
        </div>
      </div>

      <p className="mt-6 border-t border-border pt-5 text-xs text-muted-foreground">
        {t("studio.accountSettingsBefore")}{" "}
        <Link
          href="/account"
          className="rounded-sm font-medium text-accent underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
        >
          {t("studio.accountPageLink")}
        </Link>
        .
      </p>
    </>
  );
}

async function VendorSkeleton() {
  const { t } = await getServerI18n();

  return (
    <div role="status" aria-label={t("studio.loadingWorkspace")}>
      <div className="mb-5">
        <Skeleton className="h-7 w-36" />
        <Skeleton className="mt-2 h-3.5 w-64 max-w-full" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-[6.5rem] w-full rounded-xl" />
        ))}
      </div>
      <div className="mt-3 grid items-start gap-3 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-3">
          <Skeleton className="h-80 w-full rounded-xl" />
          <Skeleton className="h-56 w-full rounded-xl" />
        </div>
        <div className="flex flex-col gap-3">
          <Skeleton className="h-64 w-full rounded-xl" />
          <Skeleton className="h-48 w-full rounded-xl" />
        </div>
      </div>
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
