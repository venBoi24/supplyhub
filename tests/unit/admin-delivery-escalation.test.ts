// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- Fake Prisma facade; no database is contacted. */

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  db: {} as any,
  notifyUser: vi.fn(),
  notifyAdmins: vi.fn(),
}));

vi.mock("@/server/db/client", () => ({ getDatabase: () => state.db }));
vi.mock("@/server/delivery/matching", () => ({ startMatching: vi.fn() }));
vi.mock("@/lib/logging/logger", () => ({
  logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}));
vi.mock("@/server/delivery/notifications", () => ({
  notifyUser: state.notifyUser,
  notifyAdmins: state.notifyAdmins,
}));

import { transitionShipment } from "@/server/delivery/shipments";

/**
 * A failed delivery is the platform's problem as much as the shop's: the buyer was not served and the parcel
 * is somewhere with a driver. The seller's inbox already carried the event, so the fan-out reuses the very
 * same stored keys — the administrator's inbox resolves them through the shared message rules, and the
 * per-recipient key inside `notifyAdmins` is what keeps a retried status write from repeating the alert.
 */

let shipmentRow: any;

beforeEach(() => {
  state.notifyUser.mockReset();
  state.notifyUser.mockResolvedValue(undefined);
  state.notifyAdmins.mockReset();
  state.notifyAdmins.mockResolvedValue(undefined);

  shipmentRow = {
    id: "shipment-1",
    status: "OUT_FOR_DELIVERY",
    providerType: "SUPPLYHUB_COURIER",
    deliveryMethod: "DELIVERY",
    orderId: "order-1",
    vendorId: "vendor-1",
    failureCount: 0,
    shipmentNumber: "SHP-1",
    order: { customerId: "user-buyer", orderNumber: "ORD-0001" },
    vendor: { ownerId: "user-seller" },
    assignments: [
      {
        id: "assignment-1",
        isActive: true,
        acceptedAt: new Date(),
        courier: { userId: "user-courier" },
      },
    ],
    deliveryFeeRecord: null,
  };

  const db: any = {
    shipment: {
      findUnique: async () => shipmentRow,
      findMany: async () => [{ status: "FAILED" }],
      updateMany: async () => ({ count: 1 }),
    },
    shipmentPickupConfirmation: { count: async () => 2 },
    deliveryFeeRecord: { findUnique: async () => null },
    deliveryProof: { findFirst: async () => null },
    shipmentStatusHistory: { create: async () => ({}) },
    shipmentAssignment: { updateMany: async () => ({ count: 1 }) },
    vendorOrder: { findMany: async () => [], update: async () => ({}) },
    order: { findUnique: async () => ({ status: "PAID" }), update: async () => ({}) },
    auditLog: { create: async () => ({}) },
    $transaction: async (callback: any) => callback(db),
  };
  state.db = db;
});

async function failAttempt() {
  return transitionShipment({
    shipmentId: "shipment-1",
    to: "FAILED",
    actorId: "user-courier",
    actorRole: "COURIER",
    failureReason: "BUYER_UNAVAILABLE",
    note: "Nobody answered the gate",
  });
}

describe("failed delivery escalation", () => {
  it("carries the failure to the administrators as well as the people already addressed", async () => {
    expect(await failAttempt()).toEqual({ ok: true });

    expect(state.notifyAdmins).toHaveBeenCalledTimes(1);
    expect(state.notifyAdmins.mock.calls[0]?.[0]).toMatchObject({
      type: "shipment.failed",
      titleKey: "delivery.notifications.failed.title",
      bodyKey: "delivery.notifications.failed.body",
      dedupeKey: "shipment:shipment-1:FAILED:admin",
      data: { shipmentNumber: "SHP-1", orderNumber: "ORD-0001" },
    });

    // The buyer and the shop keep the notice they always had.
    const recipients = state.notifyUser.mock.calls.map((call) => (call[0] as any).userId);
    expect(recipients).toContain("user-buyer");
    expect(recipients).toContain("user-seller");
  });

  it("does not escalate an ordinary progress step", async () => {
    expect(
      await transitionShipment({
        shipmentId: "shipment-1",
        to: "ARRIVED_AT_DESTINATION",
        actorId: "user-courier",
        actorRole: "COURIER",
      }),
    ).toEqual({ ok: true });

    expect(state.notifyAdmins).not.toHaveBeenCalled();
  });
});
