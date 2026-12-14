import type { Metadata } from "next";
import { CalendarRange, CheckCircle2, Gauge, Timer, TriangleAlert } from "lucide-react";
import Link from "next/link";

import { MatchingHeartbeat } from "@/components/delivery/matching-heartbeat";
import {
  CourierEmptyState,
  CourierPageHeader,
  CourierPanel,
  CourierPanelHeading,
  CourierRatioBar,
  CourierStatTile,
} from "@/components/delivery/courier-ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { computeCourierPerformance } from "@/features/delivery/courier-performance";
import { getServerI18n, type ServerI18n } from "@/i18n/server";
import { requireApprovedCourier } from "@/server/auth/guards";
import { getCourierDeliveryStats, listCourierShipments } from "@/server/delivery/queries";
import { cn } from "@/lib/utils/cn";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.courierApp.performance.title"),
    description: t("delivery.courierApp.performance.description"),
    robots: { index: false, follow: false },
  };
}

/**
 * What a courier's own shipment history can prove, and — stated on the same page — what it cannot. Every
 * figure below is counted from a timestamp the transition code already writes; the three metrics the schema
 * has no column for are listed with the reason instead of a made-up value.
 */
export default async function CourierPerformancePage() {
  const [{ t, formatDate }, { courierId }] = await Promise.all([
    getServerI18n(),
    requireApprovedCourier("/courier/performance"),
  ]);

  const [shipments, stats] = await Promise.all([
    listCourierShipments(courierId),
    getCourierDeliveryStats(courierId),
  ]);
  const summary = computeCourierPerformance(shipments);
  const ns = "delivery.courierApp.performance";

  const unmeasured = [
    {
      key: "acceptanceRate",
      title: t(`${ns}.metricAcceptance`),
      body: t(`${ns}.metricAcceptanceBody`),
    },
    {
      key: "cancellationAttribution",
      title: t(`${ns}.metricCancellation`),
      body: t(`${ns}.metricCancellationBody`),
    },
    {
      key: "averageRating",
      title: t(`${ns}.metricRating`),
      body: t(`${ns}.metricRatingBody`),
    },
  ];

  return (
    <>
      <MatchingHeartbeat />

      <CourierPageHeader
        eyebrow={t("delivery.nav.courierWorkspace")}
        title={t(`${ns}.title`)}
        description={t(`${ns}.description`)}
        action={
          <Button asChild variant="secondary" size="sm">
            <Link href="/courier/reviews">{t(`${ns}.openReviews`)}</Link>
          </Button>
        }
      />

      <div className="grid items-start gap-4 lg:grid-cols-[1.15fr_0.85fr]">
        <div className="space-y-4">
          <CourierPanel className="overflow-hidden">
            <CourierPanelHeading
              icon={CalendarRange}
              title={t(`${ns}.windowTitle`)}
              meta={
                <span className="text-xs text-muted-foreground tabular-nums">
                  {t(`${ns}.windowDays`, { count: summary.windowDays })}
                </span>
              }
            />
            {summary.closed === 0 ? (
              <CourierEmptyState
                icon={Gauge}
                title={t(`${ns}.emptyTitle`)}
                body={t(`${ns}.emptyBody`)}
                action={
                  <Button asChild variant="secondary" size="md">
                    <Link href="/courier/offers">{t("delivery.nav.offers")}</Link>
                  </Button>
                }
              />
            ) : (
              <div className="grid gap-3 p-4 sm:grid-cols-2 sm:p-5">
                <CourierStatTile
                  icon={CheckCircle2}
                  label={t(`${ns}.delivered`)}
                  value={summary.delivered}
                  meta={t(`${ns}.perDayAverage`, {
                    value: formatAverage(summary.delivered / summary.windowDays),
                  })}
                />
                <CourierStatTile
                  icon={Gauge}
                  label={t(`${ns}.closed`)}
                  value={summary.closed}
                  meta={t(`${ns}.closedBody`, { count: summary.loaded })}
                />
                <CourierStatTile
                  icon={TriangleAlert}
                  label={t(`${ns}.undelivered`)}
                  value={summary.undelivered}
                  meta={t(`${ns}.undeliveredBody`)}
                />
                <CourierStatTile
                  icon={Timer}
                  label={t(`${ns}.onTime`)}
                  value={
                    summary.onTimeRate === null
                      ? t(`${ns}.noPromisedBody`)
                      : t(`${ns}.onTimeCount`, {
                          done: summary.onTime,
                          total: summary.promised,
                        })
                  }
                  meta={t(`${ns}.onTimeBasis`)}
                />
              </div>
            )}
          </CourierPanel>

          <CourierPanel className="overflow-hidden">
            <CourierPanelHeading
              icon={CalendarRange}
              title={t(`${ns}.dailyTitle`)}
              meta={
                summary.peak > 0 ? (
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {t(`${ns}.peak`, { count: summary.peak })}
                  </span>
                ) : undefined
              }
            />
            <div className="p-4 sm:p-5">
              <DailyBars summary={summary} formatDate={formatDate} t={t} />
            </div>
          </CourierPanel>
        </div>

        <div className="space-y-4">
          <CourierPanel className="overflow-hidden">
            <CourierPanelHeading icon={Gauge} title={t(`${ns}.ratesTitle`)} />
            <div className="space-y-5 p-4 sm:p-5">
              {summary.completionRate === null ? (
                <p className="text-xs leading-5 text-muted-foreground">{t(`${ns}.ratesEmpty`)}</p>
              ) : (
                <>
                  <CourierRatioBar
                    share={summary.completionRate}
                    label={t(`${ns}.completionRate`)}
                    caption={t(`${ns}.completionBasis`, {
                      done: summary.delivered,
                      total: summary.closed,
                    })}
                  />
                  {summary.onTimeRate === null ? null : (
                    <CourierRatioBar
                      share={summary.onTimeRate}
                      label={t(`${ns}.onTimeRate`)}
                      caption={t(`${ns}.onTimeBasisCount`, {
                        done: summary.onTime,
                        total: summary.promised,
                      })}
                    />
                  )}
                </>
              )}
              <dl className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-xl border border-border/60 bg-surface-sunken/40 px-3 py-2.5">
                  <dt className="text-muted-foreground">{t("delivery.nav.deliveries")}</dt>
                  <dd className="mt-1 font-display text-lg font-semibold tabular-nums">
                    {stats.inProgress}
                  </dd>
                </div>
                <div className="rounded-xl border border-border/60 bg-surface-sunken/40 px-3 py-2.5">
                  <dt className="text-muted-foreground">{t(`${ns}.awaitingPickup`)}</dt>
                  <dd className="mt-1 font-display text-lg font-semibold tabular-nums">
                    {stats.assigned}
                  </dd>
                </div>
              </dl>
              <Button asChild variant="secondary" size="sm" className="w-full">
                <Link href="/courier/deliveries">
                  {t("delivery.courierApp.home.openDeliveries")}
                </Link>
              </Button>
            </div>
          </CourierPanel>

          <CourierPanel className="overflow-hidden">
            <CourierPanelHeading
              icon={TriangleAlert}
              title={t(`${ns}.unmeasuredTitle`)}
              meta={<Badge tone="neutral">{unmeasured.length}</Badge>}
            />
            <ul className="divide-y divide-border/60">
              {unmeasured.map((metric) => (
                <li key={metric.key} className="p-4 sm:px-5">
                  <p className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                    {metric.title}
                    <Badge tone="neutral">{t(`${ns}.notMeasured`)}</Badge>
                  </p>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">{metric.body}</p>
                </li>
              ))}
            </ul>
          </CourierPanel>
        </div>
      </div>
    </>
  );
}

/**
 * Delivered parcels per calendar day across the window. Days with nothing are drawn as a stub so the shape
 * of the week stays readable; only the peak and the ends of the range are labelled, because 30 dates cannot
 * be printed legibly on a phone.
 */
function DailyBars({
  summary,
  formatDate,
  t,
}: {
  summary: ReturnType<typeof computeCourierPerformance>;
  formatDate: ServerI18n["formatDate"];
  t: ServerI18n["t"];
}) {
  const { perDay, peak } = summary;
  const first = perDay[0];
  const last = perDay[perDay.length - 1];

  return (
    <div>
      <div
        role="group"
        aria-label={t("delivery.courierApp.performance.dailyTitle")}
        className="flex h-28 items-end gap-[3px]"
      >
        {perDay.map((day) => (
          <div key={day.key} className="flex h-full flex-1 flex-col justify-end">
            <div
              aria-hidden="true"
              className={cn("rounded-t-[3px]", day.count > 0 ? "bg-accent" : "bg-border/50")}
              style={{
                height: day.count > 0 ? `${Math.max((day.count / peak) * 100, 10)}%` : "3px",
              }}
            />
          </div>
        ))}
      </div>
      <div className="mt-2 flex items-center justify-between gap-3 text-[0.6875rem] text-muted-foreground tabular-nums">
        <span>{first ? formatDate(first.date, { dateStyle: "medium" }) : ""}</span>
        <span>{t("delivery.courierApp.performance.dailyBody", { count: summary.windowDays })}</span>
        <span>{last ? formatDate(last.date, { dateStyle: "medium" }) : ""}</span>
      </div>
    </div>
  );
}

function formatAverage(value: number): string {
  return value.toFixed(1);
}

export const instant = false;
