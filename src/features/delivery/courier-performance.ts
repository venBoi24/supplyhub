import type { ShipmentStatus } from "@/generated/prisma/enums";

/**
 * The window a courier's performance figures are read across. Nothing here is a score the backend stores —
 * every number comes from timestamps a shipment already carries, and anything the schema cannot answer is
 * reported as unmeasured instead of estimated.
 */
export const COURIER_PERFORMANCE_WINDOW_DAYS = 30;

export type CourierPerformanceRow = {
  status: ShipmentStatus;
  deliveredAt: Date | null;
  failedAt: Date | null;
  returnedAt: Date | null;
  cancelledAt: Date | null;
  estimatedDeliveryAt: Date | null;
};

/** Which column the transition code stamps when a job reaches each terminal status (`shipments.ts`). */
const CLOSURE_FIELD: Partial<Record<ShipmentStatus, keyof CourierPerformanceRow>> = {
  DELIVERED: "deliveredAt",
  FAILED: "failedAt",
  RETURNED: "returnedAt",
  CANCELLED: "cancelledAt",
};

/** A closed job whose stamped time is missing is left out of the window rather than guessed at. */
export function courierClosureTime(row: CourierPerformanceRow): Date | null {
  const field = CLOSURE_FIELD[row.status];
  const value = field ? row[field] : null;
  return value instanceof Date ? value : null;
}

export function startOfLocalDay(value: Date): Date {
  const day = new Date(value);
  day.setHours(0, 0, 0, 0);
  return day;
}

/** Stable, timezone-safe key for one calendar day (also the day-bucket identity). */
export function localDayKey(value: Date): string {
  const day = startOfLocalDay(value);
  const month = `${day.getMonth() + 1}`.padStart(2, "0");
  const date = `${day.getDate()}`.padStart(2, "0");
  return `${day.getFullYear()}-${month}-${date}`;
}

export type CourierPerformanceDay = { key: string; date: Date; count: number };

export type CourierPerformanceSummary = {
  windowDays: number;
  /** Jobs that reached a terminal status with a stamped time inside the window. */
  closed: number;
  delivered: number;
  /** Closed jobs that did not end in the buyer's hands: failed, returned or cancelled. */
  undelivered: number;
  completionRate: number | null;
  /** Delivered jobs that had a promised time, and how many of those beat it. */
  promised: number;
  onTime: number;
  onTimeRate: number | null;
  perDay: CourierPerformanceDay[];
  /** The busiest single day in the window, so the bars can be scaled without a second pass. */
  peak: number;
  /** Jobs collected across the whole loaded list, including ones older than the window. */
  loaded: number;
};

/**
 * Completion, on-time and daily volume for one courier, counted from the shipped timestamps only. Rates
 * are `null` when their basis is empty so a caller can never print `0%` where nothing was measured.
 */
export function computeCourierPerformance(
  rows: readonly CourierPerformanceRow[],
  now = new Date(),
  windowDays = COURIER_PERFORMANCE_WINDOW_DAYS,
): CourierPerformanceSummary {
  const today = startOfLocalDay(now);
  const windowStart = new Date(today);
  windowStart.setDate(windowStart.getDate() - (windowDays - 1));

  const perDay: CourierPerformanceDay[] = [];
  for (let offset = 0; offset < windowDays; offset += 1) {
    const date = new Date(windowStart);
    date.setDate(date.getDate() + offset);
    perDay.push({ key: localDayKey(date), date, count: 0 });
  }
  const buckets = new Map(perDay.map((day) => [day.key, day]));

  let closed = 0;
  let delivered = 0;
  let promised = 0;
  let onTime = 0;

  for (const row of rows) {
    const closedAt = courierClosureTime(row);
    if (!closedAt || closedAt < windowStart || closedAt > now) {
      continue;
    }

    closed += 1;
    if (row.status !== "DELIVERED") {
      continue;
    }

    delivered += 1;
    buckets.get(localDayKey(closedAt))!.count += 1;

    if (row.estimatedDeliveryAt) {
      promised += 1;
      if (closedAt.getTime() <= row.estimatedDeliveryAt.getTime()) {
        onTime += 1;
      }
    }
  }

  const undelivered = closed - delivered;

  return {
    windowDays,
    closed,
    delivered,
    undelivered,
    completionRate: closed > 0 ? delivered / closed : null,
    promised,
    onTime,
    onTimeRate: promised > 0 ? onTime / promised : null,
    perDay,
    peak: perDay.reduce((max, day) => Math.max(max, day.count), 0),
    loaded: rows.length,
  };
}

/** The figures SupplyHub's stored data cannot answer today, with the reason shown next to each one. */
export const COURIER_UNMEASURED_METRICS = [
  "acceptanceRate",
  "cancellationAttribution",
  "averageRating",
] as const;

export type CourierUnmeasuredMetric = (typeof COURIER_UNMEASURED_METRICS)[number];
