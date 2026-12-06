import { describe, expect, it } from "vitest";

import {
  axisLabelIndexes,
  barHeightPercent,
  DEFAULT_TREND_WINDOW,
  parseTrendWindow,
  peakBucket,
  previousTrendBuckets,
  previousWindowRange,
  percentChange,
  summarizeTrend,
  totalOf,
  trendBuckets,
  trendSince,
  TREND_WINDOWS,
  type TrendRow,
} from "@/features/vendors/overview";

// 11 November 2026, 15:30 local time — deliberately not midnight, so a bucket boundary that drifted
// into the time-of-day would show up in these expectations.
const NOW = new Date(2026, 10, 11, 15, 30);
const DAY = 86_400_000;
const WEEK = trendBuckets("7d", NOW);

/** `offset` is days back from "today" at local midnight; the hour moves a row inside that bucket. */
function day(offset: number, hour = 0): Date {
  return new Date(2026, 10, 11 + offset, hour, 0, 0);
}

function row(at: Date, cents: number, countsAsSale = true): TrendRow {
  return { at, cents, countsAsSale };
}

describe("parseTrendWindow", () => {
  it("accepts each supported window", () => {
    for (const window of TREND_WINDOWS) {
      expect(parseTrendWindow(window)).toBe(window);
    }
  });

  it("falls back to the default for unknown or missing values", () => {
    expect(parseTrendWindow(undefined)).toBe(DEFAULT_TREND_WINDOW);
    expect(parseTrendWindow("365d")).toBe(DEFAULT_TREND_WINDOW);
    expect(parseTrendWindow("")).toBe(DEFAULT_TREND_WINDOW);
    expect(parseTrendWindow(null)).toBe(DEFAULT_TREND_WINDOW);
  });

  it("reads the first value of an array search param", () => {
    expect(parseTrendWindow(["7d", "90d"])).toBe("7d");
    expect(parseTrendWindow(["nope"])).toBe(DEFAULT_TREND_WINDOW);
  });
});

describe("trendBuckets", () => {
  it("walks oldest to newest and always ends on the bucket containing now", () => {
    for (const window of TREND_WINDOWS) {
      const buckets = trendBuckets(window, NOW);

      expect(buckets.length).toBeGreaterThan(1);
      expect(buckets[0]!.start.getTime()).toBeLessThan(buckets[1]!.start.getTime());
      expect(buckets[buckets.length - 1]!.start.getTime()).toBeLessThanOrEqual(NOW.getTime());
      expect(buckets[buckets.length - 1]!.end.getTime()).toBeGreaterThan(NOW.getTime());
    }
  });

  it("keeps buckets contiguous, half-open and at local midnight", () => {
    for (const window of TREND_WINDOWS) {
      const buckets = trendBuckets(window, NOW);

      for (const [index, bucket] of buckets.entries()) {
        expect([bucket.start.getHours(), bucket.start.getMinutes()]).toEqual([0, 0]);

        if (index > 0) {
          expect(bucket.start.getTime()).toBe(buckets[index - 1]!.end.getTime());
        }
      }
    }
  });

  it("spans 7 and 30 single days, then 13 whole weeks for the long window", () => {
    const seven = trendBuckets("7d", NOW);
    expect(seven.length).toBe(7);
    expect(seven[6]!.start.getTime() - seven[0]!.start.getTime()).toBe(6 * DAY);

    const thirty = trendBuckets("30d", NOW);
    expect(thirty.length).toBe(30);

    const ninety = trendBuckets("90d", NOW);
    expect(ninety.length).toBe(13);
    expect(ninety[1]!.start.getTime() - ninety[0]!.start.getTime()).toBe(7 * DAY);
    expect(ninety[12]!.start.getTime() - ninety[0]!.start.getTime()).toBe(84 * DAY);
  });

  it("starts the visible window at the oldest bucket", () => {
    expect(trendSince("7d", NOW)).toEqual(WEEK[0]!.start);
    expect(trendSince("7d", NOW).getTime()).toBe(day(-6).getTime());
  });
});

describe("previous window maths", () => {
  it("is exactly as long as the visible window and ends where it starts", () => {
    for (const window of TREND_WINDOWS) {
      const buckets = trendBuckets(window, NOW);
      const range = previousWindowRange(window, NOW);

      expect(range.to.getTime()).toBe(buckets[0]!.start.getTime());
      expect(range.from.getTime()).toBeLessThan(range.to.getTime());
      expect(range.to.getTime() - range.from.getTime()).toBe(
        buckets[buckets.length - 1]!.end.getTime() - buckets[0]!.start.getTime(),
      );
    }
  });

  it("shifts the whole bucket plan back one window", () => {
    const previous = previousTrendBuckets("7d", NOW);

    expect(previous.length).toBe(WEEK.length);
    expect(previous.map((bucket) => bucket.start.getTime())).toEqual(
      WEEK.map((bucket) => bucket.start.getTime() - 7 * DAY),
    );
  });
});

describe("summarizeTrend", () => {
  it("folds paid rows into the bucket that contains them", () => {
    const totals = summarizeTrend(
      [row(day(-6, 9), 10_000), row(day(-6, 18), 5_000), row(day(-2, 11), 7_500)],
      WEEK,
    );

    expect(totals[0]).toMatchObject({ salesCents: 15_000, orders: 2 });
    expect(totals[4]).toMatchObject({ salesCents: 7_500, orders: 1 });
    expect(totalOf(totals)).toEqual({ salesCents: 22_500, orders: 3 });
  });

  it("ignores rows outside the window instead of clamping them into the edge bars", () => {
    const totals = summarizeTrend(
      [row(day(-40), 90_000), row(day(3), 40_000), row(day(-6), 1_000)],
      WEEK,
    );

    expect(totals[0]!.salesCents).toBe(1_000);
    expect(totalOf(totals)).toEqual({ salesCents: 1_000, orders: 1 });
  });

  it("leaves unpaid and cancelled orders out of both figures", () => {
    const totals = summarizeTrend(
      [row(day(-1), 12_000, false), row(day(-1), 3_000), row(day(-3), 800, false)],
      WEEK,
    );

    expect(totalOf(totals)).toEqual({ salesCents: 3_000, orders: 1 });
  });

  it("returns one empty bucket per requested bucket", () => {
    const totals = summarizeTrend([], WEEK);

    expect(totals.length).toBe(WEEK.length);
    expect(totalOf(totals)).toEqual({ salesCents: 0, orders: 0 });
  });
});

describe("percentChange", () => {
  it("reports nothing to compare against when the baseline is empty", () => {
    expect(percentChange(5_000, 0)).toBeNull();
  });

  it("reads an empty window on both sides as flat, not as a new result", () => {
    expect(percentChange(0, 0)).toBe(0);
  });

  it("rounds to whole percentage points and keeps the sign", () => {
    expect(percentChange(1_250, 1_000)).toBe(25);
    expect(percentChange(900, 1_000)).toBe(-10);
    expect(percentChange(1_001, 1_000)).toBe(0);
  });
});

describe("barHeightPercent", () => {
  it("scales a value against the peak", () => {
    expect(barHeightPercent(50, 100, 0)).toBe(50);
    expect(barHeightPercent(100, 100, 0)).toBe(100);
  });

  it("never returns a negative or over-full height", () => {
    expect(barHeightPercent(-5, 100)).toBeGreaterThanOrEqual(0);
    expect(barHeightPercent(300, 100)).toBe(100);
  });

  it("keeps a visible baseline for zero-value buckets and an empty window", () => {
    expect(barHeightPercent(0, 100)).toBe(4);
    expect(barHeightPercent(0, 0)).toBe(4);
    expect(barHeightPercent(12, 100, 10)).toBe(12);
  });
});

describe("peakBucket", () => {
  it("returns null when the window holds no money", () => {
    expect(peakBucket(summarizeTrend([], WEEK))).toBeNull();
    expect(peakBucket(summarizeTrend([row(day(-1), 0)], WEEK))).toBeNull();
  });

  it("finds the busiest bucket", () => {
    const peak = peakBucket(
      summarizeTrend([row(day(-6), 1_000), row(day(-1), 9_000), row(day(-3), 4_000)], WEEK),
    );

    expect(peak?.salesCents).toBe(9_000);
    expect(peak?.start.getTime()).toBe(day(-1).getTime());
  });
});

describe("axisLabelIndexes", () => {
  it("labels every bucket when they already fit", () => {
    expect(axisLabelIndexes(3)).toEqual([0, 1, 2]);
    expect(axisLabelIndexes(4)).toEqual([0, 1, 2, 3]);
  });

  it("thins dense series to the requested slots, always keeping the ends", () => {
    const indexes = axisLabelIndexes(30);

    expect(indexes.length).toBe(4);
    expect(indexes[0]).toBe(0);
    expect(indexes[indexes.length - 1]).toBe(29);
  });

  it("never repeats an index and never points past the series", () => {
    for (const count of [5, 7, 13, 30, 90]) {
      const indexes = axisLabelIndexes(count);

      expect(new Set(indexes).size).toBe(indexes.length);
      expect(Math.max(...indexes)).toBeLessThan(count);
    }
  });
});
