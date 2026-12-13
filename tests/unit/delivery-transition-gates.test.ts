// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- Fake Prisma facade; no database is contacted. */

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  db: {} as any,
  startMatching: vi.fn(),
  notifyUser: vi.fn(),
}));

vi.mock("@/server/db/client", () => ({ getDatabase: () => state.db }));
vi.mock("@/server/delivery/matching", () => ({ startMatching: state.startMatching }));
vi.mock("@/server/delivery/notifications", () => ({
  notifyUser: state.notifyUser,
  notifyAdmins: vi.fn(),
}));

import { transitionShipment } from "@/server/delivery/shipments";

/**
 * The state-machine map is only half the rule. These pin the server-side gates that the map
 * cannot express: independent-courier pickups wait for both handover confirmations, completion
 * waits for the fee record, and every delivery needs a verified proof. A direct service call
 * must hit the same walls the UI does.
 */

let fake: {
  shipment: any;
  confirmationCount: number;
  fee: any;
  verifiedProof: any;
  updateManyCount: number;
  updateManyData: any;
  historyRows: any[];
  assignmentUpdates: any[];
  audits: any[];
};

function makeDb() {
  const db: any = {
    shipment: {
      findUnique: async () => fake.shipment,
      findMany: async () => [{ status: "PICKED_UP" }],
      updateMany: async (args: any) => {
        fake.updateManyData = args.data;
        return { count: fake.updateManyCount };
      },
    },
    shipmentPickupConfirmation: { count: async () => fake.confirmationCount },
    deliveryFeeRecord: { findUnique: async () => fake.fee },
    deliveryProof: { findFirst: async () => fake.verifiedProof },
    shipmentStatusHistory: { create: async (args: any) => fake.historyRows.push(args.data) },
    shipmentAssignment: { updateMany: async (args: any) => fake.assignmentUpdates.push(args) },
    vendorOrder: { findMany: async () => [] },
    order: { findUnique: async () => null, update: async () => ({}) },
    auditLog: { create: async (args: any) => fake.audits.push(args.data) },
    $transaction: async (callback: any) => callback(db),
  };
  return db;
}

beforeEach(() => {
  fake = {
    shipment: {
      id: "shipment-1",
      status: "ARRIVED_AT_DESTINATION",
      providerType: "SUPPLYHUB_COURIER",
      deliveryMethod: "DELIVERY",
      orderId: "order-1",
      vendorId: "vendor-1",
      failureCount: 0,
      shipmentNumber: "SHP-0001",
      order: { customerId: "user-buyer", orderNumber: "ORD-0001" },
      vendor: { ownerId: "user-seller" },
      assignments: [{ courier: { userId: "user-courier" }, company: null }],
      deliveryFeeRecord: null,
    },
    confirmationCount: 0,
    fee: { actualFee: "5000", collectionMethod: "CASH" },
    verifiedProof: { id: "proof-1" },
    updateManyCount: 1,
    updateManyData: null,
    historyRows: [],
    assignmentUpdates: [],
    audits: [],
  };
  state.startMatching.mockReset();
  state.notifyUser.mockReset();
  state.startMatching.mockResolvedValue(undefined);
  state.notifyUser.mockResolvedValue(undefined);
  state.db = makeDb();
});

describe("pickup gate", () => {
  it("refuses PICKED_UP until both parties confirmed", async () => {
    fake.shipment.status = "ARRIVED_AT_PICKUP";
    expect(
      await transitionShipment({
        shipmentId: "shipment-1",
        to: "PICKED_UP",
        actorId: "user-courier",
        actorRole: "COURIER",
      }),
    ).toEqual({ ok: false, error: "pickup_pending" });

    fake.confirmationCount = 1;
    expect(
      await transitionShipment({
        shipmentId: "shipment-1",
        to: "PICKED_UP",
        actorId: "user-courier",
        actorRole: "COURIER",
      }),
    ).toEqual({ ok: false, error: "pickup_pending" });
    expect(fake.updateManyData).toBeNull();
  });

  it("moves the shipment once both confirmations exist", async () => {
    fake.shipment.status = "ARRIVED_AT_PICKUP";
    fake.confirmationCount = 2;
    expect(
      await transitionShipment({
        shipmentId: "shipment-1",
        to: "PICKED_UP",
        actorId: "user-courier",
        actorRole: "COURIER",
      }),
    ).toEqual({ ok: true });
    expect(fake.updateManyData).toMatchObject({ status: "PICKED_UP" });
  });

  it("leaves seller-delivered pickups on their own one-party path", async () => {
    fake.shipment.status = "READY_FOR_PICKUP";
    fake.shipment.providerType = "SELLER";
    expect(
      await transitionShipment({
        shipmentId: "shipment-1",
        to: "PICKED_UP",
        actorId: "user-seller",
        actorRole: "SELLER",
      }),
    ).toEqual({ ok: true });
  });
});

describe("completion gates", () => {
  it("refuses DELIVERED before the arrival event exists", async () => {
    fake.shipment.status = "OUT_FOR_DELIVERY";
    expect(
      await transitionShipment({
        shipmentId: "shipment-1",
        to: "DELIVERED",
        actorId: "user-courier",
        actorRole: "COURIER",
      }),
    ).toEqual({ ok: false, error: "invalid_transition" });
  });

  it("refuses DELIVERED without a verified completion proof", async () => {
    fake.verifiedProof = null;
    expect(
      await transitionShipment({
        shipmentId: "shipment-1",
        to: "DELIVERED",
        actorId: "user-courier",
        actorRole: "COURIER",
      }),
    ).toEqual({ ok: false, error: "proof_required" });
  });

  it("refuses DELIVERED while the delivery fee is not on record", async () => {
    for (const fee of [
      null,
      { actualFee: null, collectionMethod: "CASH" },
      { actualFee: "5000", collectionMethod: null },
    ]) {
      fake.fee = fee;
      expect(
        await transitionShipment({
          shipmentId: "shipment-1",
          to: "DELIVERED",
          actorId: "user-courier",
          actorRole: "COURIER",
        }),
      ).toEqual({ ok: false, error: "fee_required" });
    }
    expect(fake.updateManyData).toBeNull();
  });

  it("delivers with proof and fee both present, and closes the assignment", async () => {
    expect(
      await transitionShipment({
        shipmentId: "shipment-1",
        to: "DELIVERED",
        actorId: "user-courier",
        actorRole: "COURIER",
      }),
    ).toEqual({ ok: true });

    expect(fake.updateManyData).toMatchObject({
      status: "DELIVERED",
      deliveredAt: expect.any(Date),
    });
    expect(fake.assignmentUpdates[0]).toMatchObject({
      where: { shipmentId: "shipment-1", status: "ACCEPTED", isActive: true },
      data: { status: "COMPLETED", isActive: false },
    });
    expect(fake.audits[0]).toMatchObject({ action: "SHIPMENT_DELIVERED" });
  });
});

describe("conditional write", () => {
  it("reports a lost race instead of applying a stale transition", async () => {
    fake.updateManyCount = 0;
    expect(
      await transitionShipment({
        shipmentId: "shipment-1",
        to: "DELIVERED",
        actorId: "user-courier",
        actorRole: "COURIER",
      }),
    ).toEqual({ ok: false, error: "stale_state" });
    expect(fake.historyRows).toHaveLength(0);
  });

  it("does not touch a terminal shipment", async () => {
    fake.shipment.status = "DELIVERED";
    expect(
      await transitionShipment({
        shipmentId: "shipment-1",
        to: "IN_TRANSIT",
        actorId: "user-courier",
        actorRole: "COURIER",
      }),
    ).toEqual({ ok: false, error: "terminal" });
  });
});
