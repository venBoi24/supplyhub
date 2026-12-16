// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- Fake Prisma facade for unit tests; no database is touched. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/delivery/notifications", () => ({ notifyMany: async () => {} }));

import { CheckoutError, placeOrder } from "@/features/checkout/service";
import type { CheckoutAddressInput } from "@/features/checkout/validation";

interface FakeProduct {
  id: string;
  name: string;
  slug: string;
  sku: string;
  price: string;
  currency: string;
  stock: number;
  status: string;
  vendorId: string;
  vendor: {
    id: string;
    status: string;
    latitude: string | null;
    longitude: string | null;
  };
  category: { status: string };
  images: { storageKey: string }[];
}

interface FakeItem {
  quantity: number;
  product: FakeProduct;
}

let items: FakeItem[];
let createdOrders: any[];
let stockUpdates: { id: string; count: number }[];

function product(overrides: Partial<FakeProduct> & { id: string }): FakeProduct {
  return {
    name: `Product ${overrides.id}`,
    slug: `product-${overrides.id}`,
    sku: `SKU-${overrides.id}`,
    price: "68.00",
    currency: "USD",
    stock: 10,
    status: "PUBLISHED",
    vendorId: "vendor-1",
    vendor: { id: "vendor-1", status: "APPROVED", latitude: "0", longitude: "0" },
    category: { status: "ACTIVE" },
    images: [],
    ...overrides,
  };
}

function makeDb() {
  const db: any = {
    $queryRaw: async () => [{ id: "cart-1" }],
    $transaction: async (callback: (tx: any) => Promise<unknown>) => callback(db),
    cart: {
      findUnique: async () =>
        items.length === 0 ? null : { id: "cart-1", items: items.map((item) => item) },
    },
    order: {
      create: async (args: any) => {
        createdOrders.push(args.data);
        return { id: `order-${createdOrders.length}` };
      },
      findUnique: async () => ({
        id: "order-1",
        orderNumber: "ORD-1",
        status: "UNPAID",
        currency: "USD",
        shippingTotal: "0.00",
        recipientName: "Amina Saleh",
        contactPhone: null,
        contactEmail: "amina@example.com",
        addressLine1: "12 Market Road",
        addressLine2: null,
        city: "Dar es Salaam",
        region: "Dar es Salaam",
        postalCode: "14101",
        countryCode: "TZ",
        customerLatitude: null,
        customerLongitude: null,
        deliveryMethod: "PICKUP",
        vendorOrders: [],
      }),
    },
    shipment: {
      findUnique: async () => null,
      create: async () => ({ id: "shipment-1", shipmentNumber: "SHP-1" }),
    },
    vendorOrder: {
      create: async () => ({ id: "vendor-order-1" }),
    },
    orderItem: { createMany: async () => ({ count: 1 }) },
    product: {
      updateMany: async (args: any) => {
        const result = stockUpdates.find((row) => row.id === args.where.id);
        return { count: result?.count ?? 1 };
      },
      findUnique: async () => ({ stock: 9 }),
    },
    inventoryMovement: { create: async () => ({ id: "movement-1" }) },
    cartItem: { deleteMany: async () => ({ count: 1 }) },
    auditLog: { create: async () => ({ id: "audit-1" }) },
  };
  return db;
}

const baseAddress: CheckoutAddressInput = {
  recipientName: "Amina Saleh",
  contactEmail: "amina@example.com",
  contactPhone: undefined,
  addressLine1: "12 Market Road",
  addressLine2: undefined,
  city: "Dar es Salaam",
  region: "Dar es Salaam",
  postalCode: "14101",
  countryCode: "TZ",
  deliveryMethod: "PICKUP",
};

function addressWith(overrides: Partial<CheckoutAddressInput>): CheckoutAddressInput {
  return { ...baseAddress, ...overrides };
}

describe("checkout delivery fee", () => {
  const previousEnv = {
    rate: process.env.DELIVERY_RATE_PER_KM_CENTS,
    minimum: process.env.DELIVERY_MIN_FEE_CENTS,
  };

  beforeEach(() => {
    process.env.DELIVERY_RATE_PER_KM_CENTS = "0";
    process.env.DELIVERY_MIN_FEE_CENTS = "50000";
    createdOrders = [];
    stockUpdates = [];
    items = [
      { quantity: 1, product: product({ id: "carafe" }) },
      {
        quantity: 2,
        product: product({
          id: "throw",
          price: "120.00",
          vendorId: "vendor-2",
          vendor: { id: "vendor-2", status: "APPROVED", latitude: "0.1", longitude: "0.1" },
        }),
      },
    ];
  });

  afterEach(() => {
    if (previousEnv.rate === undefined) delete process.env.DELIVERY_RATE_PER_KM_CENTS;
    else process.env.DELIVERY_RATE_PER_KM_CENTS = previousEnv.rate;
    if (previousEnv.minimum === undefined) delete process.env.DELIVERY_MIN_FEE_CENTS;
    else process.env.DELIVERY_MIN_FEE_CENTS = previousEnv.minimum;
  });

  it("records the expected fee but keeps it out of the charged total", async () => {
    const placed = await placeOrder(makeDb(), {
      customerId: "customer-1",
      cartId: "cart-1",
      address: addressWith({
        deliveryMethod: "DELIVERY",
        customerLatitude: -6.7924,
        customerLongitude: 39.2083,
      }),
    });

    expect(placed.totalCents).toBe(6800 + 24000);

    const order = createdOrders[0];
    expect(order.deliveryMethod).toBe("DELIVERY");
    expect(order.subtotal).toBe("308.00");
    expect(order.shippingTotal).toBe("1000.00");
    expect(order.total).toBe("308.00");
    expect(order.deliveryDistanceKm).not.toBeNull();
    expect(order.customerLatitude).toBe("-6.7924000");
    expect(order.customerLongitude).toBe("39.2083000");
  });

  it("records no fee for a self pickup order", async () => {
    await placeOrder(makeDb(), {
      customerId: "customer-1",
      cartId: "cart-1",
      address: addressWith({ deliveryMethod: "PICKUP" }),
    });

    const order = createdOrders[0];
    expect(order.deliveryMethod).toBe("PICKUP");
    expect(order.shippingTotal).toBe("0.00");
    expect(order.total).toBe("308.00");
    expect(order.deliveryDistanceKm).toBeNull();
    expect(order.customerLatitude).toBeNull();
  });

  it("refuses delivery without the buyer's location", async () => {
    await expect(
      placeOrder(makeDb(), {
        customerId: "customer-1",
        cartId: "cart-1",
        address: addressWith({ deliveryMethod: "DELIVERY" }),
      }),
    ).rejects.toMatchObject({ code: "invalid-request" });

    expect(createdOrders).toHaveLength(0);
  });

  it("refuses delivery from a studio with no saved location", async () => {
    const remote = items[1];
    if (!remote) throw new Error("fixture is missing the second studio");
    remote.product.vendor.latitude = null;
    remote.product.vendor.longitude = null;

    const attempt = placeOrder(makeDb(), {
      customerId: "customer-1",
      cartId: "cart-1",
      address: addressWith({
        deliveryMethod: "DELIVERY",
        customerLatitude: -6.7924,
        customerLongitude: 39.2083,
      }),
    });

    await expect(attempt).rejects.toBeInstanceOf(CheckoutError);
    await expect(attempt).rejects.toMatchObject({ code: "unavailable-items" });
    expect(createdOrders).toHaveLength(0);
  });

  it("refuses a cart that belongs to another buyer", async () => {
    const db = makeDb();
    db.$queryRaw = async () => [];

    await expect(
      placeOrder(db, {
        customerId: "someone-else",
        cartId: "cart-1",
        address: addressWith({ deliveryMethod: "PICKUP" }),
      }),
    ).rejects.toMatchObject({ code: "cart-empty" });

    expect(createdOrders).toHaveLength(0);
  });
});
