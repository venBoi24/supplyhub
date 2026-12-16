// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- Fake Prisma facade; no database is contacted. */

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  notifyMany: vi.fn(),
  audits: [] as any[],
}));

vi.mock("@/lib/logging/logger", () => ({
  logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}));

vi.mock("@/server/delivery/notifications", () => ({ notifyMany: state.notifyMany }));

import {
  createShipmentsForOrder,
  notifyShipmentPreparation,
} from "@/server/delivery/shipment-creation";

/**
 * A paid order is the moment a shop learns it has a delivery to prepare. The notice is written from the
 * rows `createShipmentsForOrder` reports, so the two halves of the rule are pinned here: the creator hands
 * back only what it actually wrote, and the notifier addresses each shipment to the owner of the shop that
 * has to pack it.
 */

function makeDb(existingVendorOrderIds: string[] = []) {
  const held = new Set(existingVendorOrderIds);
  let nextShipment = 0;

  const db: any = {
    order: {
      findUnique: async () => ({
        id: "order-1",
        orderNumber: "ORD-0001",
        status: "PAID",
        currency: "TZS",
        shippingTotal: "1000.00",
        recipientName: "Amina Juma",
        contactPhone: "+255700000000",
        contactEmail: "amina@example.test",
        addressLine1: "12 Mwai Kibaki Rd",
        addressLine2: null,
        city: "Dar es Salaam",
        region: "Dar es Salaam",
        postalCode: null,
        countryCode: "TZ",
        customerLatitude: null,
        customerLongitude: null,
        deliveryMethod: "DELIVERY",
        vendorOrders: [
          {
            id: "vo-1",
            vendorId: "vendor-1",
            subtotal: "40000.00",
            vendor: {
              id: "vendor-1",
              name: "Kariakoo Fabrics",
              ownerId: "owner-1",
              contactPhone: null,
              city: "Dar es Salaam",
              street: null,
              address: null,
              latitude: null,
              longitude: null,
            },
            items: [{ id: "item-1", quantity: 2 }],
          },
          {
            id: "vo-2",
            vendorId: "vendor-2",
            subtotal: "60000.00",
            vendor: {
              id: "vendor-2",
              name: "Mikocheni Grocers",
              ownerId: "owner-2",
              contactPhone: null,
              city: "Dar es Salaam",
              street: null,
              address: null,
              latitude: null,
              longitude: null,
            },
            items: [{ id: "item-2", quantity: 1 }],
          },
        ],
      }),
    },
    shipment: {
      findUnique: async ({ where }: any) =>
        held.has(where.vendorOrderId) ? { id: `existing-${where.vendorOrderId}` } : null,
      create: async ({ data }: any) => {
        held.add(data.vendorOrderId);
        nextShipment += 1;
        return { id: `shipment-${nextShipment}`, shipmentNumber: data.shipmentNumber };
      },
    },
    auditLog: { create: async (args: any) => state.audits.push(args.data) },
  };

  return db;
}

beforeEach(() => {
  state.notifyMany.mockReset();
  state.audits.length = 0;
});

describe("createShipmentsForOrder", () => {
  it("reports the rows it created, with the shop owner who has to prepare each", async () => {
    const result = await createShipmentsForOrder(makeDb(), "order-1");

    expect(result.created).toBe(2);
    expect(result.skipped).toBe(0);
    expect(
      result.createdShipments.map((row) => [row.id, row.orderNumber, row.vendorOwnerId]),
    ).toEqual([
      ["shipment-1", "ORD-0001", "owner-1"],
      ["shipment-2", "ORD-0001", "owner-2"],
    ]);
    expect(result.createdShipments.every((row) => row.shipmentNumber.startsWith("SHP-"))).toBe(
      true,
    );
  });

  it("reports nothing on a replayed webhook, because the shipments already exist", async () => {
    // The unique `vendor_order_id` is what makes creation idempotent; the same property has to leave the
    // seller with one notice, so a replay must hand back an empty list rather than re-counting rows.
    const result = await createShipmentsForOrder(makeDb(["vo-1", "vo-2"]), "order-1");

    expect(result).toEqual({ created: 0, skipped: 2, createdShipments: [] });
  });
});

describe("notifyShipmentPreparation", () => {
  it("sends one preparation notice per created shipment, addressed to that shop's owner", async () => {
    const { createdShipments } = await createShipmentsForOrder(makeDb(), "order-1");
    await notifyShipmentPreparation(createdShipments);

    expect(state.notifyMany).toHaveBeenCalledTimes(1);
    const inputs: any[] = state.notifyMany.mock.calls[0]?.[0] ?? [];
    expect(inputs).toHaveLength(2);
    expect(inputs[0]).toMatchObject({
      userId: "owner-1",
      type: "shipment.preparation_required",
      titleKey: "delivery.notifications.preparationRequired.title",
      bodyKey: "delivery.notifications.preparationRequired.body",
      dedupeKey: `shipment:shipment-1:preparation:owner-1`,
      data: { shipmentNumber: createdShipments[0]?.shipmentNumber, orderNumber: "ORD-0001" },
    });
    expect(inputs[1].userId).toBe("owner-2");
    // The group tables key on the prefix, so a new shipment notice belongs to the deliveries group
    // everywhere without a second edit in each inbox.
    expect(inputs.every((row: any) => row.type.startsWith("shipment."))).toBe(true);
  });

  it("writes nothing when a replay created nothing", async () => {
    const { createdShipments } = await createShipmentsForOrder(makeDb(["vo-1", "vo-2"]), "order-1");
    await notifyShipmentPreparation(createdShipments);

    const inputs = state.notifyMany.mock.calls.at(-1)?.[0] ?? [];
    expect(inputs).toEqual([]);
  });
});
