// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- Fake Prisma facade; no database is contacted. */

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  startMatching: vi.fn(),
  shipmentUpdate: vi.fn(),
  shipmentAssignmentUpdate: vi.fn(),
  logs: [] as any[],
}));

vi.mock("@/server/db/client", () => ({
  getDatabase: () => ({
    shipmentAssignment: {
      findMany: async () => [{ id: "assignment-1", shipmentId: "shipment-1" }],
      updateMany: state.shipmentAssignmentUpdate,
      count: async () => 0,
    },
    shipment: { updateMany: state.shipmentUpdate },
    order: { findUnique: async () => null, update: async () => ({}) },
    shipmentStatusHistory: { create: async () => ({}) },
    vendorOrder: { findMany: async () => [], update: async () => ({}) },
    auditLog: { create: async () => ({}) },
    $transaction: async (callback: any) => callback({}),
  }),
}));
vi.mock("@/lib/logging/logger", () => ({
  logger: {
    error: (...args: any[]) => state.logs.push(args),
    info: vi.fn(),
    warn: vi.fn(),
  },
}));
vi.mock("@/server/delivery/matching", () => ({ startMatching: state.startMatching }));

import { expireDueAssignments } from "@/server/delivery/shipments";

beforeEach(() => {
  state.startMatching.mockReset();
  state.startMatching.mockResolvedValue({ ok: true });
  state.shipmentAssignmentUpdate.mockReset();
  state.shipmentAssignmentUpdate.mockResolvedValue({ count: 1 });
  state.shipmentUpdate.mockReset();
  state.shipmentUpdate.mockResolvedValue({ count: 1 });
  state.logs = [];
});

describe("expireDueAssignments", () => {
  it("expires a lapsed offer, restores the shipment and hands it back to matching", async () => {
    const expired = await expireDueAssignments(new Date("2026-12-16T09:00:00Z"));

    expect(expired).toBe(1);
    expect(state.shipmentAssignmentUpdate).toHaveBeenCalledWith({
      where: { id: "assignment-1", status: "PENDING", isActive: true },
      data: { status: "EXPIRED", isActive: false },
    });
    expect(state.shipmentUpdate).toHaveBeenCalledWith({
      where: { id: "shipment-1", status: "ASSIGNED" },
      data: { status: "READY_FOR_PICKUP" },
    });
    expect(state.startMatching).toHaveBeenCalledWith("shipment-1");
  });

  it("keeps the expiry result when matching cannot be restarted", async () => {
    state.startMatching.mockRejectedValue(new Error("boom"));

    await expect(expireDueAssignments()).resolves.toBe(1);
    expect(state.logs).toHaveLength(1);
  });
});
