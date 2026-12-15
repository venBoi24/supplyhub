import "server-only";

import { connection } from "next/server";

import { decimalToCents } from "@/features/catalog/money";
import { getDatabase } from "@/server/db/client";
import type { OrderStatus, RefundStatus } from "@/generated/prisma/enums";

/**
 * Sales receipts, read out of the records that already exist.
 *
 * There is no `receipts` table, and adding one would mean a migration and a second copy of money that can
 * disagree with the first. A receipt is therefore a *view* of a `vendor_orders` row — the shop's own slice
 * of one order — with its `order_items`, which already snapshot the product name, unit price and quantity
 * at the moment of sale. Nothing is computed backwards from today's prices, so a receipt from last season
 * keeps saying what it said then, and a receipt cannot be edited because there is nothing to edit.
 *
 * The reference printed on it is derived the same way every time from two immutable facts (the order
 * number and the shop's own slug), so a buyer can quote it and support can find the sale, without the
 * platform having invented a numbering scheme that has to be maintained.
 */

export interface ReceiptLine {
  readonly productName: string;
  readonly sku: string;
  readonly quantity: number;
  readonly unitPriceCents: number;
  readonly lineTotalCents: number;
  readonly currency: string;
}

export interface ReceiptCreditNote {
  readonly id: string;
  readonly amountCents: number;
  readonly currency: string;
  readonly reason: string;
  readonly status: RefundStatus;
  readonly createdAt: Date;
}

export interface Receipt {
  readonly vendorOrderId: string;
  readonly receiptNumber: string;
  readonly orderNumber: string;
  readonly saleDate: Date;
  readonly paidAt: Date | null;
  readonly status: OrderStatus;
  readonly currency: string;
  readonly subtotalCents: number;
  readonly lines: readonly ReceiptLine[];
  readonly buyerName: string;
  readonly shopName: string;
  readonly shopSlug: string | null;
  readonly creditNotes: readonly ReceiptCreditNote[];
  /** More than one shop sold on this order, which changes what an order-level credit note means. */
  readonly sharedOrder: boolean;
}

const RECEIPT_STATUSES: readonly OrderStatus[] = [
  "PAID",
  "PROCESSING",
  "SHIPPED",
  "DELIVERED",
  "CANCELLED",
];

/**
 * `SH-4F2K9M` + the shop's slug is unique because both halves are: an order number is unique on `orders`
 * and a slug is unique on `vendors`. A shop with no slug yet falls back to the head of its own order-slice
 * id, which is a uuid and so is unique within the order.
 */
export function deriveReceiptNumber(input: {
  orderNumber: string;
  shopSlug: string | null;
  vendorOrderId: string;
}): string {
  const code = input.shopSlug
    ? input.shopSlug
        .replace(/[^a-z0-9]/gi, "")
        .toUpperCase()
        .slice(0, 12)
    : input.vendorOrderId.replace(/-/g, "").slice(0, 6).toUpperCase();

  return `${input.orderNumber}-${code}`;
}

/** Prisma wants a mutable enum array here; `as const` on the include would make it readonly. */
const REFUND_LEDGER_STATUSES: RefundStatus[] = ["PENDING", "SUCCEEDED"];

const receiptInclude = {
  vendor: { select: { name: true, slug: true } },
  order: {
    select: {
      orderNumber: true,
      recipientName: true,
      paidAt: true,
      placedAt: true,
      _count: { select: { vendorOrders: true } },
      refunds: {
        where: { status: { in: REFUND_LEDGER_STATUSES } },
        orderBy: { createdAt: "desc" as const },
        select: {
          id: true,
          amount: true,
          currency: true,
          reason: true,
          status: true,
          createdAt: true,
        },
      },
    },
  },
  items: {
    orderBy: { createdAt: "asc" as const },
    select: {
      productName: true,
      sku: true,
      quantity: true,
      unitPrice: true,
      lineTotal: true,
      currency: true,
    },
  },
} as const;

type ReceiptRow = NonNullable<Awaited<ReturnType<typeof findReceiptRow>>>;

async function findReceiptRow(vendorId: string, vendorOrderId: string) {
  return getDatabase().vendorOrder.findFirst({
    where: { id: vendorOrderId, vendorId },
    include: receiptInclude,
  });
}

function toReceipt(row: ReceiptRow): Receipt | null {
  if (!row.order) return null;

  return {
    vendorOrderId: row.id,
    receiptNumber: deriveReceiptNumber({
      orderNumber: row.order.orderNumber,
      shopSlug: row.vendor.slug,
      vendorOrderId: row.id,
    }),
    orderNumber: row.order.orderNumber,
    // The slice is created when the buyer checks out; that is the date of the sale.
    saleDate: row.createdAt,
    paidAt: row.order.paidAt,
    status: row.status,
    currency: row.currency,
    subtotalCents: decimalToCents(row.subtotal),
    lines: row.items.map((item) => ({
      productName: item.productName,
      sku: item.sku,
      quantity: item.quantity,
      unitPriceCents: decimalToCents(item.unitPrice),
      lineTotalCents: decimalToCents(item.lineTotal),
      currency: item.currency,
    })),
    buyerName: row.order.recipientName,
    shopName: row.vendor.name,
    shopSlug: row.vendor.slug,
    creditNotes: row.order.refunds.map((refund) => ({
      id: refund.id,
      amountCents: decimalToCents(refund.amount),
      currency: refund.currency,
      reason: refund.reason,
      status: refund.status,
      createdAt: refund.createdAt,
    })),
    sharedOrder: row.order._count.vendorOrders > 1,
  };
}

/**
 * One shop's receipts, newest first.
 *
 * `search` matches the order number or the derived receipt number, `statuses` narrows to the states a
 * receipt is issued in, and the date range is on the sale itself. Every filter carries `vendorId` in the
 * `where`, so a query string can never widen a shop's ledger to another shop's sales.
 */
export async function listVendorReceipts(
  vendorId: string,
  filters: {
    search?: string;
    statuses?: readonly OrderStatus[];
    from?: Date;
    to?: Date;
    take?: number;
    /** The shop's own slug, so a pasted receipt number can be split back into its order half. */
    shopSlug?: string | null;
  } = {},
) {
  await connection();

  const orderNumber = orderHalfOf(filters.search, filters.shopSlug);

  const rows = await getDatabase().vendorOrder.findMany({
    where: {
      vendorId,
      status: { in: [...(filters.statuses ?? RECEIPT_STATUSES)] },
      ...(filters.from || filters.to
        ? {
            createdAt: {
              ...(filters.from ? { gte: filters.from } : {}),
              ...(filters.to ? { lte: filters.to } : {}),
            },
          }
        : {}),
      ...(orderNumber
        ? { order: { orderNumber: { contains: orderNumber, mode: "insensitive" } } }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    take: filters.take ?? 60,
    include: receiptInclude,
  });

  return rows
    .map((row) => toReceipt(row))
    .filter((receipt): receipt is Receipt => receipt !== null);
}

/**
 * A buyer quotes `SH-4F2K9M-KILN`; the ledger is indexed on the order number, which is the part before the
 * shop's own suffix. Stripping a suffix this shop could not have produced leaves the string untouched, so a
 * plain order number still matches and a wrong one simply finds nothing.
 */
export function orderHalfOf(
  search: string | undefined,
  shopSlug: string | null | undefined,
): string | undefined {
  const term = search?.trim();
  if (!term) return undefined;

  const code = shopSlug ? shopSlug.replace(/[^a-z0-9]/gi, "").toUpperCase() : "";
  if (code && term.toUpperCase().endsWith(`-${code}`) && term.length > code.length + 1) {
    return term.slice(0, -(code.length + 1));
  }

  return term;
}

export async function getVendorReceipt(vendorId: string, vendorOrderId: string) {
  await connection();
  const row = await findReceiptRow(vendorId, vendorOrderId);

  return row ? toReceipt(row) : null;
}

/** Totals for the ledger header, from the same rows the list shows. */
export function summarizeReceipts(receipts: readonly Receipt[]) {
  const issued = receipts.filter((receipt) => receipt.paidAt !== null);
  const credited = receipts.reduce(
    (total, receipt) =>
      total +
      receipt.creditNotes
        .filter((note) => note.status === "SUCCEEDED")
        .reduce((sum, note) => sum + note.amountCents, 0),
    0,
  );

  return {
    count: receipts.length,
    paidCount: issued.length,
    grossCents: issued.reduce((total, receipt) => total + receipt.subtotalCents, 0),
    creditedCents: credited,
    currencies: [...new Set(receipts.map((receipt) => receipt.currency))],
  };
}

export { RECEIPT_STATUSES };
