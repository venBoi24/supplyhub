import "server-only";

import { connection } from "next/server";

import { DEFAULT_CURRENCY } from "@/features/catalog/constants";
import { decimalToCents } from "@/features/catalog/money";
import type { OrderStatus } from "@/generated/prisma/enums";
import { getDatabase } from "@/server/db/client";

import type { TrendRow } from "./overview";

/**
 * Reads behind the studio overview: the sales series for a time window and the count of orders a
 * seller still has to act on.
 *
 * Deliberately narrow — the dashboard must not pull every order line the way
 * `checkout/vendor-operations.listVendorOrders` does for its table. The window filter rides the
 * existing `@@index([vendorId, status, createdAt])` on `vendor_orders`, and the rows come back as
 * plain integer cents so nothing downstream does currency maths.
 */

/** Money is genuinely coming in only from a paid-or-onward order: the admin chart's own set. */
const SALE_STATUSES: readonly OrderStatus[] = ["PAID", "PROCESSING", "SHIPPED", "DELIVERED"];

/** Anything a seller still has to work on: not delivered, not cancelled, not expired. */
const OPEN_STATUSES: readonly OrderStatus[] = ["AWAITING_PAYMENT", "PAID", "PROCESSING", "SHIPPED"];

export interface VendorOverviewSeries {
  /** The currency the series is reported in — the window's dominant order currency. */
  readonly currency: string;
  readonly rows: readonly TrendRow[];
  /** Lines priced in another currency, left out of the money totals but still counted. */
  readonly otherCurrencyLines: number;
  readonly openOrders: number;
}

export async function getVendorOverviewSeries(
  vendorId: string,
  since: Date,
): Promise<VendorOverviewSeries> {
  await connection();
  const database = getDatabase();

  const [lines, openOrders] = await Promise.all([
    database.vendorOrder.findMany({
      where: { vendorId, createdAt: { gte: since } },
      orderBy: { createdAt: "asc" },
      select: { createdAt: true, subtotal: true, currency: true, status: true },
    }),
    database.vendorOrder.count({ where: { vendorId, status: { in: [...OPEN_STATUSES] } } }),
  ]);

  // A shop may in principle bill more than one currency, and adding `12 USD` to `20 000 TZS`
  // would be a fabrication. Money is therefore reported in the window's dominant currency — the
  // same single-currency assumption `payments/vendor-queries.getVendorEarnings` already makes —
  // and every line that falls outside it is counted but excluded from the totals, then surfaced
  // to the page as `otherCurrencyLines` so the chart can say so.
  const currencyCount = new Map<string, number>();
  for (const line of lines) {
    currencyCount.set(line.currency, (currencyCount.get(line.currency) ?? 0) + 1);
  }

  let currency = DEFAULT_CURRENCY;
  let best = 0;
  for (const [candidate, count] of currencyCount) {
    if (count > best) {
      currency = candidate;
      best = count;
    }
  }

  let otherCurrencyLines = 0;
  const rows: TrendRow[] = [];

  for (const line of lines) {
    const countsAsSale = SALE_STATUSES.includes(line.status);

    if (line.currency !== currency) {
      otherCurrencyLines += 1;
      rows.push({ at: line.createdAt, cents: 0, countsAsSale });
      continue;
    }

    rows.push({ at: line.createdAt, cents: decimalToCents(line.subtotal), countsAsSale });
  }

  return { currency, rows, otherCurrencyLines, openOrders };
}

/**
 * How many of the shop's orders sit in each state, for the dashboard's delivery-and-orders strip.
 *
 * `PAID` is what a seller reads as "new": the money is confirmed and nobody has touched the parcel
 * yet. `AWAITING_PAYMENT` is deliberately not counted as new work — an unpaid order is the buyer's
 * task, not the shop's, and putting it in the same tile would send a seller chasing an order that may
 * never happen.
 */
export async function countVendorOrdersByStatus(vendorId: string) {
  await connection();
  const groups = await getDatabase().vendorOrder.groupBy({
    by: ["status"],
    where: { vendorId },
    _count: { _all: true },
  });

  const counts = Object.fromEntries(
    groups.map((group) => [group.status, group._count._all]),
  ) as Partial<Record<OrderStatus, number>>;

  return {
    byStatus: counts,
    total: groups.reduce((sum, group) => sum + group._count._all, 0),
    newOrders: counts.PAID ?? 0,
    processing: counts.PROCESSING ?? 0,
    shipped: counts.SHIPPED ?? 0,
    delivered: counts.DELIVERED ?? 0,
  };
}
