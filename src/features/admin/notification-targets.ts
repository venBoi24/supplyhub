import "server-only";

import { z } from "zod";

import { getDatabase } from "@/server/db/client";

/**
 * Where an administrator's notice can honestly take them.
 *
 * `Notification.data` is JSON a workflow wrote, so every reference in it is text rather than a permission:
 * an id is only used after it parses as an id, and it only becomes a link once a record carrying it
 * actually exists. Anything else stays as the plain text the message already shows, so a forged or stale
 * payload cannot point an administrator's click at a page that would refuse them or show nothing.
 *
 * An administrator sees every shop's deliveries, so these lookups are scoped by the role rather than by an
 * owner — `requireAdmin()` at the page is what authorises the read, exactly as on the delivery pages the
 * links land on.
 */
const idSchema = z.string().uuid();
const shipmentNumberSchema = z.string().min(1).max(32);

function readReference(data: unknown, key: string) {
  if (typeof data !== "object" || data === null) {
    return undefined;
  }

  return idSchema.safeParse((data as Record<string, unknown>)[key]).data;
}

export async function resolveAdminNotificationTargets(data: unknown): Promise<{
  shipmentId?: string;
  vendorId?: string;
  courierId?: string;
  productId?: string;
}> {
  const vendorId = readReference(data, "vendorId");
  const courierId = readReference(data, "courierId");
  const productId = readReference(data, "productId");
  const shipmentNumber =
    typeof data === "object" && data !== null
      ? shipmentNumberSchema.safeParse((data as Record<string, unknown>).shipmentNumber).data
      : undefined;

  const database = getDatabase();
  const [shipment, vendor, courier, product] = await Promise.all([
    shipmentNumber
      ? database.shipment.findFirst({ where: { shipmentNumber }, select: { id: true } })
      : null,
    vendorId ? database.vendor.findFirst({ where: { id: vendorId }, select: { id: true } }) : null,
    courierId
      ? database.courierProfile.findFirst({ where: { id: courierId }, select: { id: true } })
      : null,
    productId
      ? database.product.findFirst({ where: { id: productId }, select: { id: true } })
      : null,
  ]);

  return {
    shipmentId: shipment?.id,
    vendorId: vendor?.id,
    courierId: courier?.id,
    productId: product?.id,
  };
}
