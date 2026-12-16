import "server-only";

import type { PrismaClient } from "@/generated/prisma/client";
import { Prisma } from "@/generated/prisma/client";
import { centsToDecimalString, decimalToCents } from "@/features/catalog/money";
import { recordAuditEvent } from "@/server/audit/audit-log";
import {
  createShipmentsForOrder,
  notifyShipmentPreparation,
  type CreatedShipment,
} from "@/server/delivery/shipment-creation";
import { logger } from "@/lib/logging/logger";

import { MAX_CART_QUANTITY } from "@/features/cart/constants";
import { quoteVendorDelivery, resolveDeliveryFeeRules } from "./delivery-fee";
import { createOrderNumber } from "./order-number";
import type { PlacedOrder } from "./types";
import type { CheckoutAddressInput } from "./validation";

export type CheckoutErrorCode =
  "cart-empty" | "unavailable-items" | "currency-mismatch" | "invalid-request";

/**
 * The deployment's fee rule. The checkout preview is handed the very same object, so the number a buyer is
 * shown is computed by the arithmetic that prices their order rather than by a second copy of the constants.
 */
export function getDeliveryFeeRules() {
  return resolveDeliveryFeeRules({
    ratePerKmCents: process.env.DELIVERY_RATE_PER_KM_CENTS,
    minimumFeeCents: process.env.DELIVERY_MIN_FEE_CENTS,
  });
}

export class CheckoutError extends Error {
  constructor(
    readonly code: CheckoutErrorCode,
    message: string,
    readonly details: string[] = [],
  ) {
    super(message);
    this.name = "CheckoutError";
  }
}

export interface PlaceOrderInput {
  customerId: string;
  cartId: string;
  address: CheckoutAddressInput;
}

const checkoutCartInclude = {
  items: {
    orderBy: { createdAt: "asc" },
    include: {
      product: {
        select: {
          id: true,
          slug: true,
          name: true,
          sku: true,
          price: true,
          currency: true,
          stock: true,
          status: true,
          vendorId: true,
          vendor: { select: { id: true, status: true, latitude: true, longitude: true } },
          category: { select: { status: true } },
          images: {
            where: { status: "APPROVED" },
            orderBy: { sortOrder: "asc" },
            take: 1,
            select: { storageKey: true },
          },
        },
      },
    },
  },
} as const satisfies Prisma.CartInclude;

type CheckoutCart = Prisma.CartGetPayload<{ include: typeof checkoutCartInclude }>;

function isOrderNumberCollision(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002" &&
    String(error.meta?.target ?? "").includes("order_number")
  );
}

/**
 * Creates the parent order, one vendor order per studio, immutable item snapshots and the
 * matching shipments in a single transaction. Stock is decremented with a conditional update so
 * concurrent checkouts cannot oversell; any failure rolls the whole order back. The order stays
 * UNPAID: there is no online payment step, and nothing here records a payment.
 */
export async function placeOrder(
  database: PrismaClient,
  input: PlaceOrderInput,
): Promise<PlacedOrder> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const { placed, createdShipments } = await runCheckout(database, input);

      // Notify after the commit so a rolled-back order never tells a seller to prepare a parcel.
      if (createdShipments.length > 0) {
        try {
          await notifyShipmentPreparation(createdShipments);
        } catch (error) {
          logger.error("shipment.preparation_notify_failed", {
            orderNumber: placed.orderNumber,
            error,
          });
        }
      }

      return placed;
    } catch (error) {
      if (attempt < 2 && isOrderNumberCollision(error)) {
        continue;
      }

      throw error;
    }
  }

  throw new CheckoutError("invalid-request", "The order could not be placed. Try again.");
}

async function runCheckout(
  database: PrismaClient,
  input: PlaceOrderInput,
): Promise<{ placed: PlacedOrder; createdShipments: CreatedShipment[] }> {
  const now = new Date();

  return database.$transaction(async (transaction) => {
    // Lock the cart row so two concurrent submissions cannot both consume the same lines.
    const locked = await transaction.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "carts"
      WHERE "id" = ${input.cartId}::uuid AND "user_id" = ${input.customerId}::uuid
      FOR UPDATE
    `;

    if (locked.length === 0) {
      throw new CheckoutError("cart-empty", "Your cart could not be found. Add an object first.");
    }

    const cart: CheckoutCart | null = await transaction.cart.findUnique({
      where: { id: input.cartId },
      include: checkoutCartInclude,
    });

    if (!cart || cart.items.length === 0) {
      throw new CheckoutError("cart-empty", "Your cart is empty.");
    }

    const currency = cart.items[0]?.product.currency;

    if (!currency) {
      throw new CheckoutError("cart-empty", "Your cart is empty.");
    }

    const vendorCoordinates = new Map<
      string,
      { latitude: Prisma.Decimal | null; longitude: Prisma.Decimal | null }
    >();

    const problems: string[] = [];

    for (const item of cart.items) {
      const product = item.product;

      if (
        product.status !== "PUBLISHED" ||
        product.vendor.status !== "APPROVED" ||
        product.category.status !== "ACTIVE"
      ) {
        problems.push(`${product.name} is no longer available.`);
        continue;
      }

      if (product.currency !== currency) {
        problems.push(`${product.name} is priced in ${product.currency}, not ${currency}.`);
        continue;
      }

      if (item.quantity > product.stock) {
        problems.push(
          product.stock === 0
            ? `${product.name} is sold out.`
            : `${product.name}: only ${product.stock} left.`,
        );
        continue;
      }

      if (item.quantity < 1 || item.quantity > MAX_CART_QUANTITY) {
        problems.push(`${product.name} has an invalid quantity.`);
      }
    }

    if (problems.length > 0) {
      throw new CheckoutError(
        "unavailable-items",
        "Some objects in your cart need attention before checkout.",
        problems,
      );
    }

    if (cart.items.some((item) => item.product.currency !== currency)) {
      throw new CheckoutError(
        "currency-mismatch",
        "Objects priced in different currencies cannot be ordered together.",
      );
    }

    const orderNumber = createOrderNumber(now);

    const groups = new Map<
      string,
      {
        vendorId: string;
        subtotalCents: number;
        items: {
          productId: string;
          productName: string;
          productSlug: string;
          sku: string;
          imageKey: string | null;
          unitPriceCents: number;
          quantity: number;
          lineTotalCents: number;
        }[];
      }
    >();

    let subtotalCents = 0;
    let itemCount = 0;

    for (const item of cart.items) {
      const product = item.product;
      if (!vendorCoordinates.has(product.vendorId)) {
        vendorCoordinates.set(product.vendorId, {
          latitude: product.vendor.latitude,
          longitude: product.vendor.longitude,
        });
      }
      const unitPriceCents = decimalToCents(product.price);
      const lineTotalCents = unitPriceCents * item.quantity;
      const snapshot = {
        productId: product.id,
        productName: product.name,
        productSlug: product.slug,
        sku: product.sku,
        imageKey: product.images[0]?.storageKey ?? null,
        unitPriceCents,
        quantity: item.quantity,
        lineTotalCents,
      };

      const group = groups.get(product.vendorId) ?? {
        vendorId: product.vendorId,
        subtotalCents: 0,
        items: [],
      };

      group.items.push(snapshot);
      group.subtotalCents += lineTotalCents;
      groups.set(product.vendorId, group);

      subtotalCents += lineTotalCents;
      itemCount += item.quantity;
    }

    const deliveryMethod = input.address.deliveryMethod ?? "PICKUP";
    const feeRules = getDeliveryFeeRules();

    let shippingCents = 0;
    let deliveryDistanceKm: number | null = null;

    if (deliveryMethod === "DELIVERY") {
      const customerLatitude = input.address.customerLatitude;
      const customerLongitude = input.address.customerLongitude;

      if (customerLatitude === undefined || customerLongitude === undefined) {
        throw new CheckoutError(
          "invalid-request",
          "Use your location to calculate delivery distance and price.",
        );
      }

      const legs = [...groups.values()].map((group) => {
        const coordinates = vendorCoordinates.get(group.vendorId);
        const latitude = coordinates?.latitude;
        const longitude = coordinates?.longitude;

        return {
          vendorId: group.vendorId,
          latitude: latitude === null || latitude === undefined ? null : Number(latitude),
          longitude: longitude === null || longitude === undefined ? null : Number(longitude),
        };
      });
      const quotes = quoteVendorDelivery(
        legs,
        { latitude: customerLatitude, longitude: customerLongitude },
        feeRules,
      );

      if (quotes.some((quote) => !quote.available)) {
        throw new CheckoutError(
          "unavailable-items",
          "Delivery is not available for one of the studios in your cart.",
        );
      }

      shippingCents = quotes.reduce((total, quote) => total + (quote.feeCents ?? 0), 0);
      deliveryDistanceKm = quotes.reduce((total, quote) => total + (quote.distanceKm ?? 0), 0);
    }

    // The delivery fee is collected by the assigned courier from the buyer, so it is
    // recorded on the order but never charged online or settled to the seller.
    const totalCents = subtotalCents;

    const order = await transaction.order.create({
      data: {
        orderNumber,
        customerId: input.customerId,
        status: "UNPAID",
        currency,
        subtotal: centsToDecimalString(subtotalCents),
        shippingTotal: centsToDecimalString(shippingCents),
        taxTotal: "0.00",
        discountTotal: "0.00",
        total: centsToDecimalString(totalCents),
        recipientName: input.address.recipientName,
        contactEmail: input.address.contactEmail,
        contactPhone: input.address.contactPhone ?? null,
        addressLine1: input.address.addressLine1,
        addressLine2: input.address.addressLine2 ?? null,
        city: input.address.city,
        region: input.address.region,
        postalCode: input.address.postalCode,
        countryCode: input.address.countryCode,
        deliveryMethod,
        deliveryDistanceKm: deliveryDistanceKm === null ? null : deliveryDistanceKm.toFixed(3),
        customerLatitude:
          input.address.customerLatitude === undefined
            ? null
            : input.address.customerLatitude.toFixed(7),
        customerLongitude:
          input.address.customerLongitude === undefined
            ? null
            : input.address.customerLongitude.toFixed(7),
      },
      select: { id: true },
    });

    for (const group of groups.values()) {
      const vendorOrder = await transaction.vendorOrder.create({
        data: {
          orderId: order.id,
          vendorId: group.vendorId,
          status: "UNPAID",
          currency,
          subtotal: centsToDecimalString(group.subtotalCents),
        },
        select: { id: true },
      });

      await transaction.orderItem.createMany({
        data: group.items.map((item) => ({
          orderId: order.id,
          vendorOrderId: vendorOrder.id,
          productId: item.productId,
          productName: item.productName,
          productSlug: item.productSlug,
          sku: item.sku,
          imageKey: item.imageKey,
          unitPrice: centsToDecimalString(item.unitPriceCents),
          quantity: item.quantity,
          lineTotal: centsToDecimalString(item.lineTotalCents),
          currency,
        })),
      });
    }

    for (const item of cart.items) {
      const updated = await transaction.product.updateMany({
        where: {
          id: item.productId,
          status: "PUBLISHED",
          stock: { gte: item.quantity },
          vendor: { status: "APPROVED" },
          category: { status: "ACTIVE" },
        },
        data: { stock: { decrement: item.quantity } },
      });

      if (updated.count !== 1) {
        throw new CheckoutError(
          "unavailable-items",
          `${item.product.name} just sold out. Review your cart and try again.`,
        );
      }

      const current = await transaction.product.findUnique({
        where: { id: item.productId },
        select: { stock: true },
      });

      await transaction.inventoryMovement.create({
        data: {
          productId: item.productId,
          actorId: input.customerId,
          delta: -item.quantity,
          reason: "SALE",
          resultingStock: current?.stock ?? 0,
          note: `Sold on order ${orderNumber}.`,
        },
      });
    }

    await transaction.cartItem.deleteMany({ where: { cartId: cart.id } });

    const shipmentResult = await createShipmentsForOrder(transaction, order.id);

    await recordAuditEvent(transaction, {
      actorId: input.customerId,
      action: "ORDER_PLACED",
      targetType: "order",
      targetId: order.id,
      metadata: { orderNumber, vendorCount: groups.size, itemCount },
    });

    logger.info("order.placed", {
      orderId: order.id,
      orderNumber,
      vendorCount: groups.size,
      itemCount,
    });

    return {
      placed: {
        id: order.id,
        orderNumber,
        currency,
        totalCents: subtotalCents,
        itemCount,
        vendorCount: groups.size,
      },
      createdShipments: shipmentResult.createdShipments,
    };
  });
}
