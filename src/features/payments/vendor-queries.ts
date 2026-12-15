import "server-only";

import { connection } from "next/server";

import { decimalToCents } from "@/features/catalog/money";
import { DEFAULT_CURRENCY } from "@/features/catalog/constants";
import { getDatabase } from "@/server/db/client";
import type { CommissionEntryType, OrderStatus, RefundStatus } from "@/generated/prisma/enums";

const RESERVED = ["PENDING", "APPROVED", "PROCESSING"] as const;
const PAID = ["PAID", "RECONCILED"] as const;

/**
 * The states in which a shop's slice of an order counts as a sale. The receipts ledger issues in the same
 * set, so a figure on this page and a receipt for the same order can never disagree.
 */
const SALE_STATUSES: OrderStatus[] = ["PAID", "PROCESSING", "SHIPPED", "DELIVERED"];
const CREDIT_STATUSES: RefundStatus[] = ["PENDING", "SUCCEEDED"];

export interface VendorSalesFigures {
  /** Product money the shop sold, from its own order slices. A delivery fee is never part of it. */
  salesCents: number;
  salesCount: number;
  completedCents: number;
  completedCount: number;
  creditedCents: number;
  currency: string;
}

export interface VendorLedgerEntry {
  id: string;
  type: CommissionEntryType;
  amountCents: number;
  currency: string;
  createdAt: Date;
  vendorOrderId: string | null;
}

export interface VendorCreditRecord {
  id: string;
  orderNumber: string;
  amountCents: number;
  currency: string;
  reason: string;
  status: RefundStatus;
  createdAt: Date;
  /** More than one shop sold on the order, so the figure is not this shop's alone. */
  sharedOrder: boolean;
}

export interface VendorMoneyRecords {
  sales: VendorSalesFigures;
  entries: VendorLedgerEntry[];
  credits: VendorCreditRecord[];
}

/**
 * The shop's own money, read out of the rows the platform already wrote.
 *
 * Nothing here is calculated backwards: sales are the `vendor_orders` slices frozen at checkout, earnings
 * and commission are the ledger entries the payment wrote, and credits are the refund rows a decision
 * created. A refund is recorded against the buyer's whole order, so when several shops sold on it the
 * figure is labelled as shared rather than silently split — inventing that split would be inventing money.
 */
export async function getVendorMoneyRecords(vendorId: string): Promise<VendorMoneyRecords> {
  await connection();
  const database = getDatabase();

  const [sold, completed, entries, credits] = await Promise.all([
    database.vendorOrder.aggregate({
      where: { vendorId, status: { in: SALE_STATUSES } },
      _count: true,
      _sum: { subtotal: true },
    }),
    database.vendorOrder.aggregate({
      where: { vendorId, status: "DELIVERED" },
      _count: true,
      _sum: { subtotal: true },
    }),
    database.commissionLedger.findMany({
      where: { vendorId },
      orderBy: { createdAt: "desc" },
      take: 24,
      select: {
        id: true,
        type: true,
        amount: true,
        currency: true,
        createdAt: true,
        vendorOrderId: true,
      },
    }),
    database.refund.findMany({
      where: { status: { in: CREDIT_STATUSES }, order: { vendorOrders: { some: { vendorId } } } },
      orderBy: { createdAt: "desc" },
      take: 12,
      select: {
        id: true,
        amount: true,
        currency: true,
        reason: true,
        status: true,
        createdAt: true,
        order: {
          select: {
            orderNumber: true,
            _count: { select: { vendorOrders: true } },
          },
        },
      },
    }),
  ]);

  const succeededCents = credits
    .filter((credit) => credit.status === "SUCCEEDED")
    .reduce((total, credit) => total + decimalToCents(credit.amount), 0);

  return {
    sales: {
      salesCents: sold._sum.subtotal ? decimalToCents(sold._sum.subtotal) : 0,
      salesCount: sold._count,
      completedCents: completed._sum.subtotal ? decimalToCents(completed._sum.subtotal) : 0,
      completedCount: completed._count,
      creditedCents: succeededCents,
      currency: DEFAULT_CURRENCY,
    },
    entries: entries.map((entry) => ({
      id: entry.id,
      type: entry.type,
      amountCents: decimalToCents(entry.amount),
      currency: entry.currency,
      createdAt: entry.createdAt,
      vendorOrderId: entry.vendorOrderId,
    })),
    credits: credits.map((credit) => ({
      id: credit.id,
      orderNumber: credit.order.orderNumber,
      amountCents: decimalToCents(credit.amount),
      currency: credit.currency,
      reason: credit.reason,
      status: credit.status,
      createdAt: credit.createdAt,
      sharedOrder: credit.order._count.vendorOrders > 1,
    })),
  };
}

export async function getVendorEarnings(vendorId: string) {
  await connection();
  const database = getDatabase();
  const [earnings, payouts, held, paidOut] = await Promise.all([
    database.commissionLedger.aggregate({
      where: { vendorId, type: "VENDOR_EARNING", currency: DEFAULT_CURRENCY },
      _sum: { amount: true },
    }),
    database.payout.findMany({
      where: { vendorId },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        status: true,
        amount: true,
        currency: true,
        reference: true,
        periodStart: true,
        periodEnd: true,
        createdAt: true,
        paidAt: true,
        reconciledAt: true,
      },
    }),
    database.payout.aggregate({
      where: { vendorId, status: { in: [...RESERVED] }, currency: DEFAULT_CURRENCY },
      _sum: { amount: true },
    }),
    database.payout.aggregate({
      where: { vendorId, status: { in: [...PAID] }, currency: DEFAULT_CURRENCY },
      _sum: { amount: true },
    }),
  ]);
  const earningsCents = earnings._sum.amount ? decimalToCents(earnings._sum.amount) : 0;
  const reservedCents = held._sum.amount ? decimalToCents(held._sum.amount) : 0;
  const paidCents = paidOut._sum.amount ? decimalToCents(paidOut._sum.amount) : 0;
  return {
    currency: DEFAULT_CURRENCY,
    earningsCents,
    reservedCents,
    paidCents,
    availableCents: earningsCents - reservedCents - paidCents,
    payouts: payouts.map((payout) => ({
      ...payout,
      amountCents: decimalToCents(payout.amount),
    })),
  };
}
