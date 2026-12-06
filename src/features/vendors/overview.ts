/**
 * Seller overview trend maths.
 *
 * The dashboard has to answer "is this window better or worse than the one before it" from
 * persisted rows only, so everything here is framework-free and works on plain values the queries
 * already return. Money stays in integer cents (see `features/catalog/money`) — no floating-point
 * arithmetic touches a currency figure.
 *
 * Windows are calendar-based and computed from the server clock, the same convention the
 * storefront uses for new arrivals (`features/catalog/new-arrivals.ts`), so a seller who reloads
 * `?window=7d` sees the buckets the previous request drew, and nothing here depends on the browser.
 */

export const TREND_WINDOWS = ["7d", "30d", "90d"] as const;

export type TrendWindow = (typeof TREND_WINDOWS)[number];

export const DEFAULT_TREND_WINDOW: TrendWindow = "30d";

/**
 * Bucket plan per window. The short windows are daily — the way a seller reads a sales chart —
 * and `90d` groups into whole weeks so ninety hairlines never collapse into a single band at
 * phone width.
 */
const BUCKET_PLAN: Record<TrendWindow, { count: number; daysPerBucket: number }> = {
  "7d": { count: 7, daysPerBucket: 1 },
  "30d": { count: 30, daysPerBucket: 1 },
  "90d": { count: 13, daysPerBucket: 7 },
};

/** Resolve an untrusted search-param value to a supported window. */
export function parseTrendWindow(value: unknown): TrendWindow {
  const candidate = Array.isArray(value) ? value[0] : value;

  return typeof candidate === "string" && (TREND_WINDOWS as readonly string[]).includes(candidate)
    ? (candidate as TrendWindow)
    : DEFAULT_TREND_WINDOW;
}

export interface TrendBucket {
  /** Inclusive start, local midnight. */
  readonly start: Date;
  /** Exclusive end, local midnight of the following bucket. */
  readonly end: Date;
}

function startOfLocalDay(value: Date): Date {
  const start = new Date(value);
  start.setHours(0, 0, 0, 0);

  return start;
}

function addDays(value: Date, days: number): Date {
  const next = new Date(value);
  next.setDate(next.getDate() + days);

  return next;
}

/**
 * Buckets run oldest → newest and always end with the bucket that contains `now`, so the newest
 * bar is "today" (or "this week") rather than a stale calendar boundary.
 */
export function trendBuckets(
  window: TrendWindow = DEFAULT_TREND_WINDOW,
  now: Date = new Date(),
): TrendBucket[] {
  const { count, daysPerBucket } = BUCKET_PLAN[window];
  const today = startOfLocalDay(now);
  const buckets: TrendBucket[] = [];

  for (let index = count - 1; index >= 0; index -= 1) {
    const start = addDays(today, -index * daysPerBucket);
    buckets.push({ start, end: addDays(start, daysPerBucket) });
  }

  return buckets;
}

/** Inclusive start of the visible window — the `where` boundary a query should use. */
export function trendSince(
  window: TrendWindow = DEFAULT_TREND_WINDOW,
  now: Date = new Date(),
): Date {
  const buckets = trendBuckets(window, now);

  return buckets[0]!.start;
}

/**
 * The equally long window that ends where the visible one starts. Comparing two identical
 * lengths is what makes the delta honest: a 30-day window never compares itself against 7 days.
 */
export function previousWindowRange(
  window: TrendWindow = DEFAULT_TREND_WINDOW,
  now: Date = new Date(),
): { from: Date; to: Date } {
  const buckets = trendBuckets(window, now);
  const { count, daysPerBucket } = BUCKET_PLAN[window];
  const from = addDays(buckets[0]!.start, -count * daysPerBucket);

  return { from, to: buckets[0]!.start };
}

/**
 * The same bucket plan shifted back one window, so a comparison figure is built the way the visible
 * one is — same lengths, same calendar boundaries, just earlier.
 */
export function previousTrendBuckets(
  window: TrendWindow = DEFAULT_TREND_WINDOW,
  now: Date = new Date(),
): TrendBucket[] {
  const buckets = trendBuckets(window, now);
  const { count, daysPerBucket } = BUCKET_PLAN[window];
  const shift = count * daysPerBucket;

  return buckets.map((bucket) => ({
    start: addDays(bucket.start, -shift),
    end: addDays(bucket.end, -shift),
  }));
}

export interface TrendRow {
  readonly at: Date;
  readonly cents: number;
  /** A line counts as revenue only when its order reached a paid-or-onward status. */
  readonly countsAsSale: boolean;
}

export interface TrendBucketTotal {
  readonly start: Date;
  readonly end: Date;
  readonly salesCents: number;
  readonly orders: number;
}

/**
 * Folds rows into the visible buckets. Rows outside the window are ignored rather than clamped
 * into the first or last bar, so a bar never claims sales it did not have. Both figures count only
 * rows that reached a paid-or-onward status: an order a buyer abandoned or cancelled is not a sale
 * the seller made, and a chart that mixed the two would make a bad week look busier than it was.
 */
export function summarizeTrend(
  rows: readonly TrendRow[],
  buckets: readonly TrendBucket[],
): TrendBucketTotal[] {
  const totals = buckets.map((bucket) => ({
    start: bucket.start,
    end: bucket.end,
    salesCents: 0,
    orders: 0,
  }));

  for (const row of rows) {
    if (!row.countsAsSale) continue;

    const index = buckets.findIndex((bucket) => row.at >= bucket.start && row.at < bucket.end);
    if (index === -1) continue;

    const total = totals[index]!;
    total.orders += 1;
    total.salesCents += row.cents;
  }

  return totals;
}

/** Window totals: sales cents and order count, for the KPI headline and its delta. */
export function totalOf(totals: readonly Pick<TrendBucketTotal, "salesCents" | "orders">[]): {
  salesCents: number;
  orders: number;
} {
  return totals.reduce(
    (sum, entry) => ({
      salesCents: sum.salesCents + entry.salesCents,
      orders: sum.orders + entry.orders,
    }),
    { salesCents: 0, orders: 0 },
  );
}

/**
 * Change against the previous window as a rounded percentage. `null` means "not comparable" —
 * an empty baseline with activity now — and the caller decides the wording ("new this period").
 */
export function percentChange(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;

  return Math.round(((current - previous) / Math.abs(previous)) * 100);
}

/**
 * Bar height as a percentage of its track, with a visible floor so a zero-value bucket still
 * reads as a baseline instead of disappearing. `max <= 0` (an entirely empty window) returns the
 * floor for every bar, which is what the empty chart state expects.
 */
export function barHeightPercent(value: number, max: number, floor = 4): number {
  if (max <= 0) return floor;
  if (value <= 0) return floor;

  return Math.max(floor, Math.min(100, Math.round((value / max) * 100)));
}

/** The busiest bucket, or `null` when nothing happened — used for the "best period" footnote. */
export function peakBucket(totals: readonly TrendBucketTotal[]): TrendBucketTotal | null {
  let peak: TrendBucketTotal | null = null;

  for (const total of totals) {
    if (total.salesCents === 0) continue;
    if (peak === null || total.salesCents > peak.salesCents) peak = total;
  }

  return peak;
}

/**
 * How many bars get a date caption. Phones and the in-app preview are narrow, so the axis keeps a
 * handful of reference points rather than one label per bar, which would collide at 390px.
 */
export function axisLabelIndexes(bucketCount: number, slots = 4): number[] {
  if (bucketCount <= slots) return Array.from({ length: bucketCount }, (_, index) => index);

  const step = (bucketCount - 1) / (slots - 1);

  return Array.from({ length: slots }, (_, index) => Math.round(index * step));
}
