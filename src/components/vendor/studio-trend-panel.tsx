import Link from "next/link";
import type { ReactNode } from "react";
import { Activity } from "lucide-react";

import { StudioPanel } from "@/components/vendor/studio-panel";
import { barHeightPercent } from "@/features/vendors/overview";

export interface StudioTrendBar {
  /** Bucket start, used as the React key and the tooltip anchor. */
  readonly key: string;
  readonly salesCents: number;
  readonly orders: number;
  /** Full sentence for assistive tech and the native tooltip: "6 Dec — TZS 12,000 from 3 orders". */
  readonly ariaLabel: string;
  /** Caption under the axis, or `null` for buckets too dense to label. */
  readonly axisLabel: string | null;
  readonly isPeak: boolean;
}

export interface StudioTrendPeriodOption {
  readonly href: string;
  readonly label: string;
  readonly current: boolean;
}

export interface StudioTrendPanelProps {
  readonly eyebrow: string;
  readonly title: string;
  readonly bars: readonly StudioTrendBar[];
  readonly legendSalesLabel: string;
  readonly legendOrdersLabel: string;
  readonly periodAriaLabel: string;
  readonly periods: readonly StudioTrendPeriodOption[];
  readonly summary: readonly { label: string; value: string }[];
  readonly empty: { title: string; body: string; action?: ReactNode } | null;
  readonly footnote?: ReactNode;
}

const CHART_HEIGHT = "10.5rem";

/**
 * Sales and orders for one window, drawn the way the rest of the app draws a series: flexbox
 * columns with percentage heights, no chart library and no client JavaScript. Each column carries
 * a `title` and an `sr-only` sentence, so the exact figures are reachable by hover, by a screen
 * reader and by the summary strip above the axis.
 *
 * The two series are normalised against their own peaks — a currency total and an order count
 * share no unit — which the footnote states instead of faking a second axis.
 */
export function StudioTrendPanel({
  eyebrow,
  title,
  bars,
  legendSalesLabel,
  legendOrdersLabel,
  periodAriaLabel,
  periods,
  summary,
  empty,
  footnote,
}: StudioTrendPanelProps) {
  const maxSalesCents = Math.max(...bars.map((bar) => bar.salesCents), 0);
  const maxOrders = Math.max(...bars.map((bar) => bar.orders), 0);
  const isEmpty = empty !== null;

  const periodControl = (
    <div
      role="group"
      aria-label={periodAriaLabel}
      className="flex items-center gap-0.5 rounded-lg border border-border bg-surface-muted/60 p-0.5"
    >
      {periods.map((period) => (
        <Link
          key={period.href}
          href={period.href}
          aria-current={period.current ? "page" : undefined}
          className={`rounded-md px-2.5 py-1 text-[0.6875rem] font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none ${
            period.current
              ? "bg-surface text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {period.label}
        </Link>
      ))}
    </div>
  );

  const summaryStrip =
    summary.length > 0 ? (
      <dl className="flex flex-wrap items-end gap-x-6 gap-y-3">
        {summary.map((item) => (
          <div key={item.label} className="min-w-0">
            <dt className="eyebrow text-muted-foreground">{item.label}</dt>
            <dd className="mt-1 font-display text-[1.0625rem] leading-tight font-semibold tracking-[-0.02em] break-words tabular-nums">
              {item.value}
            </dd>
          </div>
        ))}
      </dl>
    ) : null;

  return (
    <StudioPanel
      id="studio-trend"
      eyebrow={eyebrow}
      title={title}
      action={periodControl}
      summary={isEmpty ? null : summaryStrip}
      footer={footnote}
      bodyClassName={isEmpty ? "" : "px-3 py-4 sm:px-4"}
    >
      {isEmpty ? (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border-strong/70 bg-surface-muted/30 px-5 py-10 text-center sm:px-8">
          <span
            aria-hidden="true"
            className="grid size-10 place-items-center rounded-lg border border-border bg-surface text-muted-foreground"
          >
            <Activity className="size-5" />
          </span>
          <p className="max-w-sm text-sm font-medium">{empty.title}</p>
          <p className="max-w-md text-[0.8125rem] leading-5 text-muted-foreground">{empty.body}</p>
          {empty.action ? (
            <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
              {empty.action}
            </div>
          ) : null}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pb-2">
            <span className="inline-flex items-center gap-1.5 text-[0.6875rem] text-muted-foreground">
              <span aria-hidden="true" className="h-2.5 w-1.5 rounded-[2px] bg-accent" />
              {legendSalesLabel}
            </span>
            <span className="inline-flex items-center gap-1.5 text-[0.6875rem] text-muted-foreground">
              <span
                aria-hidden="true"
                className="h-2.5 w-1.5 rounded-[2px] bg-sage/40 ring-1 ring-sage/50 ring-inset"
              />
              {legendOrdersLabel}
            </span>
          </div>

          <div
            className="relative flex items-end gap-[2px] border-b border-border"
            style={{ height: CHART_HEIGHT }}
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-border/70"
            />
            {bars.map((bar) => {
              const salesHeight = barHeightPercent(bar.salesCents, maxSalesCents, 0);
              const ordersHeight = barHeightPercent(bar.orders, maxOrders, 0);
              const quiet = bar.salesCents === 0 && bar.orders === 0;

              return (
                <div
                  key={bar.key}
                  title={bar.ariaLabel}
                  className="group relative flex h-full min-w-0 flex-1 items-end justify-center"
                >
                  <span className="sr-only">{bar.ariaLabel}</span>
                  {quiet ? (
                    <span
                      aria-hidden="true"
                      className="h-[3px] w-full rounded-[1px] bg-border-strong/60"
                    />
                  ) : null}
                  {!quiet && ordersHeight > 0 ? (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-[12%] bottom-0 rounded-t-[3px] bg-sage/25 ring-1 ring-sage/35 transition-colors ring-inset group-hover:bg-sage/35"
                      style={{ height: `${ordersHeight}%` }}
                    />
                  ) : null}
                  {salesHeight > 0 ? (
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none absolute inset-x-[30%] bottom-0 rounded-t-[3px] transition-colors group-hover:bg-accent ${
                        bar.isPeak ? "bg-accent" : "bg-accent/80"
                      }`}
                      style={{ height: `${salesHeight}%` }}
                    />
                  ) : null}
                </div>
              );
            })}
          </div>

          <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-2 text-[0.5625rem] leading-4 text-muted-foreground tabular-nums">
            {bars
              .filter((bar) => bar.axisLabel !== null)
              .map((bar) => (
                <span key={`${bar.key}-axis`} className="whitespace-nowrap">
                  {bar.axisLabel}
                </span>
              ))}
          </div>
        </>
      )}
    </StudioPanel>
  );
}
