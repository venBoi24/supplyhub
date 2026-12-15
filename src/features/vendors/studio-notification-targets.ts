import "server-only";

import { getDatabase } from "@/server/db/client";

/**
 * Whether a notification's own references point at something this seller is allowed to open.
 *
 * `Notification.data` is JSON a workflow wrote, so a shipment number or an order number in it is text, not
 * a permission. Each reference is resolved against the seller's own shop — a shipment through the order that
 * carries it, an order number through this vendor's slice of it — and an id only comes back when the row is
 * genuinely theirs. A reference that does not resolve renders as the plain number it is, and the seller is
 * never sent to a page that would refuse them.
 */
export async function resolveStudioNotificationTargets(input: {
  vendorId: string;
  shipmentNumber?: string;
  orderNumber?: string;
}): Promise<{ shipmentId?: string; vendorOrderId?: string }> {
  const db = getDatabase();
  const [shipment, vendorOrder] = await Promise.all([
    input.shipmentNumber
      ? db.shipment.findFirst({
          where: {
            shipmentNumber: input.shipmentNumber,
            vendorOrder: { vendorId: input.vendorId },
          },
          select: { id: true },
        })
      : null,
    input.orderNumber
      ? db.vendorOrder.findFirst({
          where: { vendorId: input.vendorId, order: { orderNumber: input.orderNumber } },
          select: { id: true },
        })
      : null,
  ]);

  return { shipmentId: shipment?.id, vendorOrderId: vendorOrder?.id };
}
