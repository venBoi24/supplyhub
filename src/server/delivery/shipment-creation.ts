import "server-only";

import crypto from "node:crypto";

import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type {
  DeliveryMethod,
  DeliveryProviderType,
  ShipmentStatus,
} from "@/generated/prisma/enums";
import { centsToDecimalString, decimalToCents } from "@/features/catalog/money";
import { logger } from "@/lib/logging/logger";
import { auditDelivery } from "@/server/delivery/audit";

type Db = Prisma.TransactionClient | PrismaClient;

export interface ShipmentCreationResult {
  created: number;
  skipped: number;
}

/** Build a unique, human-readable shipment number (<= 32 chars). */
export function buildShipmentNumber(now = new Date()): string {
  const stamp = now.getTime().toString(36).toUpperCase();
  const random = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `SHP-${stamp}-${random}`;
}

export function buildTrackingNumber(now = new Date()): string {
  const stamp = now.getTime().toString(36).toUpperCase();
  const random = crypto.randomBytes(4).toString("hex").toUpperCase();
  return `TRK${stamp}${random}`;
}

/**
 * Split the order-level shipping total across vendor orders in proportion to their
 * subtotals. Uses integer cents so no floating point is involved and the allocated
 * total always equals the order shipping total.
 */
export function allocateShippingCents(
  totalCents: number,
  subtotalsCents: readonly number[],
): number[] {
  const count = subtotalsCents.length;
  if (count === 0) return [];

  const sum = subtotalsCents.reduce((acc, value) => acc + value, 0);
  if (sum <= 0) {
    const base = Math.floor(totalCents / count);
    const remainder = totalCents - base * count;
    return subtotalsCents.map((_, index) => base + (index === count - 1 ? remainder : 0));
  }

  const allocations = subtotalsCents.map((subtotal) => Math.floor((totalCents * subtotal) / sum));
  const allocated = allocations.reduce((acc, value) => acc + value, 0);
  allocations[count - 1] = (allocations[count - 1] ?? 0) + (totalCents - allocated);
  return allocations;
}

export function mapShipmentDeliveryMethod(method: DeliveryMethod): DeliveryMethod {
  return method === "PICKUP" ? "STORE_PICKUP" : method;
}

export function mapProviderType(method: DeliveryMethod): DeliveryProviderType {
  if (method === "SELLER_DELIVERY") return "SELLER";
  if (method === "PICKUP" || method === "STORE_PICKUP") return "SELLER";
  return "SUPPLYHUB_COURIER";
}

export function initialShipmentStatus(method: DeliveryMethod): ShipmentStatus {
  return method === "PICKUP" || method === "STORE_PICKUP" ? "READY_FOR_PICKUP" : "PENDING";
}

/**
 * Create exactly one shipment per vendor order for a paid order. Idempotent: an
 * existing shipment for a vendor order is skipped, and the unique constraint on
 * `vendor_order_id` protects against concurrent creation.
 */
export async function createShipmentsForOrder(
  db: Db,
  orderId: string,
): Promise<ShipmentCreationResult> {
  const order = await db.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      orderNumber: true,
      status: true,
      currency: true,
      shippingTotal: true,
      recipientName: true,
      contactPhone: true,
      contactEmail: true,
      addressLine1: true,
      addressLine2: true,
      city: true,
      region: true,
      postalCode: true,
      countryCode: true,
      customerLatitude: true,
      customerLongitude: true,
      deliveryMethod: true,
      vendorOrders: {
        select: {
          id: true,
          vendorId: true,
          subtotal: true,
          vendor: {
            select: {
              id: true,
              name: true,
              contactPhone: true,
              city: true,
              street: true,
              address: true,
              latitude: true,
              longitude: true,
            },
          },
          items: { select: { id: true, quantity: true } },
        },
      },
    },
  });

  if (!order) return { created: 0, skipped: 0 };
  if (order.status !== "PAID" && order.status !== "PROCESSING" && order.status !== "SHIPPED") {
    return { created: 0, skipped: 0 };
  }

  const shippingCents = decimalToCents(order.shippingTotal);
  const subtotals = order.vendorOrders.map((vo) => decimalToCents(vo.subtotal));
  const allocations = allocateShippingCents(shippingCents, subtotals);
  const now = new Date();
  const shipmentMethod = mapShipmentDeliveryMethod(order.deliveryMethod);
  const providerType = mapProviderType(order.deliveryMethod);
  const status = initialShipmentStatus(order.deliveryMethod);

  let created = 0;
  let skipped = 0;

  for (const [index, vendorOrder] of order.vendorOrders.entries()) {
    const existing = await db.shipment.findUnique({
      where: { vendorOrderId: vendorOrder.id },
      select: { id: true },
    });
    if (existing) {
      skipped += 1;
      continue;
    }

    const deliveryFee = allocations[index] ?? 0;
    const vendor = vendorOrder.vendor;

    try {
      const shipment = await db.shipment.create({
        data: {
          shipmentNumber: buildShipmentNumber(now),
          trackingNumber: buildTrackingNumber(now),
          orderId: order.id,
          vendorOrderId: vendorOrder.id,
          vendorId: vendorOrder.vendorId,
          status,
          providerType,
          deliveryMethod: shipmentMethod,
          currency: order.currency,
          deliveryFee: centsToDecimalString(deliveryFee),
          pickupName: vendor.name,
          pickupContactPhone: vendor.contactPhone ?? null,
          pickupAddressLine1: vendor.address ?? vendor.street ?? vendor.name,
          pickupCity: vendor.city ?? order.city,
          pickupRegion: vendor.city ?? order.region,
          pickupCountryCode: order.countryCode,
          pickupLatitude: vendor.latitude,
          pickupLongitude: vendor.longitude,
          recipientName: order.recipientName,
          recipientPhone: order.contactPhone,
          recipientEmail: order.contactEmail,
          dropoffAddressLine1: order.addressLine1,
          dropoffAddressLine2: order.addressLine2,
          dropoffCity: order.city,
          dropoffRegion: order.region,
          dropoffPostalCode: order.postalCode,
          dropoffCountryCode: order.countryCode,
          dropoffLatitude: order.customerLatitude,
          dropoffLongitude: order.customerLongitude,
          readyForPickupAt: status === "READY_FOR_PICKUP" ? now : null,
          items: {
            create: vendorOrder.items.map((item) => ({
              orderItemId: item.id,
              quantity: item.quantity,
            })),
          },
        },
        select: { id: true, shipmentNumber: true },
      });

      await auditDelivery(db, {
        actorId: null,
        action: "SHIPMENT_CREATED",
        targetType: "shipment",
        targetId: shipment.id,
        metadata: {
          orderId: order.id,
          orderNumber: order.orderNumber,
          vendorOrderId: vendorOrder.id,
          shipmentNumber: shipment.shipmentNumber,
        },
      });

      created += 1;
    } catch (error) {
      // A concurrent creator won the unique constraint; treat as already created.
      if (isUniqueViolation(error)) {
        skipped += 1;
        continue;
      }
      throw error;
    }
  }

  if (created > 0) {
    logger.info("shipments.created", { orderId, orderNumber: order.orderNumber, created, skipped });
  }

  return { created, skipped };
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2002"
  );
}
