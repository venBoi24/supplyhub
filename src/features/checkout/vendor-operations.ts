import "server-only";

import { connection } from "next/server";

import { getDatabase } from "@/server/db/client";
import type { OrderStatus } from "@/generated/prisma/enums";

export async function listVendorOrders(
  vendorId: string,
  filters: { statuses?: readonly OrderStatus[] } = {},
) {
  await connection();
  return getDatabase().vendorOrder.findMany({
    where: {
      vendorId,
      ...(filters.statuses && filters.statuses.length > 0
        ? { status: { in: [...filters.statuses] } }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: {
      id: true,
      status: true,
      currency: true,
      subtotal: true,
      createdAt: true,
      order: { select: { orderNumber: true, recipientName: true } },
      items: { select: { productName: true, sku: true, quantity: true } },
    },
  });
}

/**
 * One vendor's slice of an order, read-only. A seller sees the lines they supply and the
 * delivery address they need to hand the parcel to; they never see the buyer's payment record,
 * the other vendors' lines, or the order's internal identifiers.
 */
export async function getVendorOrderDetail(vendorId: string, vendorOrderId: string) {
  await connection();
  return getDatabase().vendorOrder.findFirst({
    where: { id: vendorOrderId, vendorId },
    select: {
      id: true,
      status: true,
      currency: true,
      subtotal: true,
      createdAt: true,
      updatedAt: true,
      shipment: {
        select: {
          id: true,
          shipmentNumber: true,
          trackingNumber: true,
          status: true,
          providerType: true,
          deliveryMethod: true,
          deliveryFee: true,
          currency: true,
          updatedAt: true,
        },
      },
      order: {
        select: {
          orderNumber: true,
          status: true,
          placedAt: true,
          paidAt: true,
          recipientName: true,
          contactPhone: true,
          addressLine1: true,
          addressLine2: true,
          city: true,
          region: true,
          postalCode: true,
          countryCode: true,
          deliveryMethod: true,
          currency: true,
        },
      },
      items: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          productName: true,
          productSlug: true,
          sku: true,
          imageKey: true,
          unitPrice: true,
          quantity: true,
          lineTotal: true,
          currency: true,
        },
      },
    },
  });
}
