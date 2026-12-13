// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- Fake Prisma facade; no database is contacted. */

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  db: {} as any,
  transition: vi.fn(),
}));

vi.mock("@/server/db/client", () => ({ getDatabase: () => state.db }));
vi.mock("@/server/delivery/shipments", () => ({ transitionShipment: state.transition }));

import { confirmPickup } from "@/server/delivery/pickup";

/**
 * The independent-courier handover is two-party and server-gated: each side records its own
 * confirmation exactly once, and the shipment only becomes PICKED_UP when both rows exist.
 * A direct call must not be able to skip a party, record someone else's confirmation, or
 * confirm a shipment that never reached the pickup point.
 */

let fake: {
  shipment: any;
  nextReads: any[];
  reads: number;
  createCount: number;
  confirmations: Array<{ party: string }>;
  createManyCalls: any[];
  audits: any[];
};

function makeDb() {
  const db: any = {
    shipment: {
      findUnique: async () => {
        fake.reads += 1;
        return fake.reads === 1 ? fake.shipment : (fake.nextReads.shift() ?? fake.shipment);
      },
    },
    shipmentPickupConfirmation: {
      createMany: async (args: any) => {
        fake.createManyCalls.push(args);
        return { count: fake.createCount };
      },
      findMany: async () => fake.confirmations,
    },
    auditLog: { create: async (args: any) => fake.audits.push(args.data) },
    $transaction: async (callback: any) => callback(db),
  };
  return db;
}

beforeEach(() => {
  fake = {
    shipment: {
      id: "shipment-1",
      status: "ARRIVED_AT_PICKUP",
      providerType: "SUPPLYHUB_COURIER",
      vendor: { ownerId: "user-seller" },
      assignments: [{ id: "assignment-1", courier: { userId: "user-courier" } }],
    },
    nextReads: [],
    reads: 0,
    createCount: 1,
    confirmations: [],
    createManyCalls: [],
    audits: [],
  };
  state.transition.mockReset();
  state.transition.mockResolvedValue({ ok: true });
  state.db = makeDb();
});

describe("two-party pickup confirmation", () => {
  it("refuses a shipment that does not exist", async () => {
    fake.shipment = null;
    expect(
      await confirmPickup({ shipmentId: "missing", actorId: "user-seller", party: "SELLER" }),
    ).toEqual({ ok: false, error: "not_found" });
  });

  it("is not applicable to seller-delivered shipments", async () => {
    fake.shipment.providerType = "SELLER";
    expect(
      await confirmPickup({ shipmentId: "shipment-1", actorId: "user-seller", party: "SELLER" }),
    ).toEqual({ ok: false, error: "two_party_not_applicable" });
  });

  it("only lets the owning shop confirm the seller side", async () => {
    expect(
      await confirmPickup({ shipmentId: "shipment-1", actorId: "user-stranger", party: "SELLER" }),
    ).toEqual({ ok: false, error: "forbidden" });
    expect(fake.createManyCalls).toHaveLength(0);
  });

  it("only lets the actively assigned courier confirm receipt", async () => {
    expect(
      await confirmPickup({ shipmentId: "shipment-1", actorId: "user-seller", party: "COURIER" }),
    ).toEqual({ ok: false, error: "forbidden" });

    fake.shipment.assignments = [];
    expect(
      await confirmPickup({ shipmentId: "shipment-1", actorId: "user-courier", party: "COURIER" }),
    ).toEqual({ ok: false, error: "forbidden" });
  });

  it("refuses confirmation before the courier reached the pickup point", async () => {
    fake.shipment.status = "ASSIGNED";
    expect(
      await confirmPickup({ shipmentId: "shipment-1", actorId: "user-seller", party: "SELLER" }),
    ).toEqual({ ok: false, error: "not_arrived" });
    expect(state.transition).not.toHaveBeenCalled();
  });

  it("records the first side without moving the shipment", async () => {
    fake.confirmations = [{ party: "SELLER" }];
    const result = await confirmPickup({
      shipmentId: "shipment-1",
      actorId: "user-seller",
      party: "SELLER",
      latitude: -6.7924,
      longitude: 39.2083,
      accuracyMeters: 12,
    });

    expect(result).toEqual({ ok: true, confirmed: true, pickedUp: false });
    expect(fake.createManyCalls[0]).toMatchObject({
      data: [
        {
          shipmentId: "shipment-1",
          assignmentId: "assignment-1",
          party: "SELLER",
          actorId: "user-seller",
          latitude: -6.7924,
          longitude: 39.2083,
          accuracyMeters: 12,
        },
      ],
      skipDuplicates: true,
    });
    expect(fake.audits[0]).toMatchObject({
      action: "SHIPMENT_PICKUP_CONFIRMED",
      metadata: { party: "SELLER", hasCoordinates: true },
    });
    expect(state.transition).not.toHaveBeenCalled();
  });

  it("writes PICKED_UP once both sides have confirmed", async () => {
    fake.confirmations = [{ party: "SELLER" }, { party: "COURIER" }];
    const result = await confirmPickup({
      shipmentId: "shipment-1",
      actorId: "user-courier",
      party: "COURIER",
    });

    expect(result).toEqual({ ok: true, confirmed: true, pickedUp: true });
    expect(state.transition).toHaveBeenCalledWith(
      expect.objectContaining({
        shipmentId: "shipment-1",
        to: "PICKED_UP",
        actorId: "user-courier",
        actorRole: "COURIER",
      }),
    );
  });

  it("treats a repeated click as idempotent and writes no second audit row", async () => {
    fake.confirmations = [{ party: "SELLER" }];
    fake.createCount = 0;
    const result = await confirmPickup({
      shipmentId: "shipment-1",
      actorId: "user-seller",
      party: "SELLER",
    });

    expect(result).toEqual({ ok: true, confirmed: true, pickedUp: false });
    expect(fake.audits).toHaveLength(0);
  });

  it("does not re-transition a shipment that is already on the road", async () => {
    fake.shipment.status = "IN_TRANSIT";
    fake.confirmations = [{ party: "SELLER" }, { party: "COURIER" }];
    const result = await confirmPickup({
      shipmentId: "shipment-1",
      actorId: "user-courier",
      party: "COURIER",
    });

    expect(result).toEqual({ ok: true, confirmed: true, pickedUp: true });
    expect(state.transition).not.toHaveBeenCalled();
  });

  it("accepts a concurrent pickup that the other side already won", async () => {
    fake.confirmations = [{ party: "SELLER" }, { party: "COURIER" }];
    state.transition.mockResolvedValue({ ok: false, error: "stale_state" });
    fake.nextReads = [{ status: "PICKED_UP" }];

    expect(
      await confirmPickup({ shipmentId: "shipment-1", actorId: "user-courier", party: "COURIER" }),
    ).toEqual({ ok: true, confirmed: true, pickedUp: true });
  });

  it("reports a genuine transition failure instead of pretending success", async () => {
    fake.confirmations = [{ party: "SELLER" }, { party: "COURIER" }];
    state.transition.mockResolvedValue({ ok: false, error: "stale_state" });
    fake.nextReads = [{ status: "ARRIVED_AT_PICKUP" }];

    expect(
      await confirmPickup({ shipmentId: "shipment-1", actorId: "user-courier", party: "COURIER" }),
    ).toEqual({ ok: false, error: "stale_state" });
  });
});
