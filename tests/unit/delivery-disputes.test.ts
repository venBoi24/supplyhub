// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- Fake Prisma facade; no database is contacted. */

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  db: {} as any,
  notifyAdmins: vi.fn(),
  notifyUser: vi.fn(),
}));

vi.mock("@/server/db/client", () => ({ getDatabase: () => state.db }));
vi.mock("@/server/delivery/notifications", () => ({
  notifyAdmins: state.notifyAdmins,
  notifyUser: state.notifyUser,
}));

import {
  countOpenDisputes,
  listOpenDisputes,
  openShipmentDispute,
  resolveShipmentDispute,
} from "@/server/delivery/disputes";

/**
 * A dispute is an exception record, never a way to move a shipment: opening one derives the
 * party from the caller's real relationship, refuses duplicates, and lands an audit row plus
 * an administrator notification. Resolution is an admin-only state change with the same trail.
 */

let fake: {
  shipment: any;
  existingOpen: any;
  createdId: string;
  dispute: any;
  disputeUpdate: any;
  audits: any[];
  listWhere: any;
};

function makeDb() {
  const db: any = {
    shipment: { findUnique: async () => fake.shipment },
    deliveryDispute: {
      findFirst: async () => fake.existingOpen,
      create: async () => ({ id: fake.createdId }),
      findUnique: async () => fake.dispute,
      update: async (args: any) => {
        fake.disputeUpdate = args;
        return { id: args.where.id, ...args.data };
      },
      findMany: async (args: any) => {
        fake.listWhere = args.where;
        return [];
      },
      count: async (args: any) => {
        fake.listWhere = args.where;
        return 2;
      },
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
      shipmentNumber: "SHP-0001",
      order: { customerId: "user-buyer" },
      vendor: { ownerId: "user-seller" },
      assignments: [{ courier: { userId: "user-courier" }, company: { userId: "user-company" } }],
    },
    existingOpen: null,
    createdId: "dispute-1",
    dispute: null,
    disputeUpdate: null,
    audits: [],
    listWhere: null,
  };
  state.notifyAdmins.mockReset();
  state.notifyUser.mockReset();
  state.db = makeDb();
});

describe("opening a dispute", () => {
  it("refuses an unknown shipment", async () => {
    fake.shipment = null;
    expect(
      await openShipmentDispute({ shipmentId: "missing", actorId: "user-buyer", reason: "Stuck" }),
    ).toEqual({ ok: false, error: "not_found" });
  });

  it("derives the party from the caller's real relationship", async () => {
    for (const [actorId, party] of [
      ["user-buyer", "BUYER"],
      ["user-seller", "SELLER"],
      ["user-courier", "COURIER"],
      ["user-company", "DELIVERY_COMPANY"],
    ] as const) {
      const result = await openShipmentDispute({
        shipmentId: "shipment-1",
        actorId,
        reason: "Handover not confirmed",
      });
      expect(result).toEqual({ ok: true, disputeId: "dispute-1" });
      expect(fake.audits.at(-1)?.metadata.party).toBe(party);
    }
  });

  it("refuses a stranger with no relationship to the shipment", async () => {
    expect(
      await openShipmentDispute({
        shipmentId: "shipment-1",
        actorId: "user-stranger",
        reason: "Nonsense",
      }),
    ).toEqual({ ok: false, error: "forbidden" });
    expect(fake.audits).toHaveLength(0);
  });

  it("refuses a second open dispute from the same person", async () => {
    fake.existingOpen = { id: "dispute-0" };
    expect(
      await openShipmentDispute({
        shipmentId: "shipment-1",
        actorId: "user-buyer",
        reason: "Again",
      }),
    ).toEqual({ ok: false, error: "already_open" });
  });

  it("audits the opening and queues it for administrators", async () => {
    const result = await openShipmentDispute({
      shipmentId: "shipment-1",
      actorId: "user-buyer",
      reason: "Wrong parcel",
      detail: "The box contained a different item.",
    });
    expect(result).toEqual({ ok: true, disputeId: "dispute-1" });

    expect(fake.audits[0]).toMatchObject({
      action: "DELIVERY_DISPUTE_OPENED",
      metadata: { disputeId: "dispute-1", party: "BUYER" },
    });
    expect(state.notifyAdmins).toHaveBeenCalledWith(
      expect.objectContaining({ dedupeKey: "dispute:dispute-1" }),
    );
  });
});

describe("resolving a dispute", () => {
  const open = {
    id: "dispute-1",
    status: "OPEN",
    openedById: "user-buyer",
    shipmentId: "shipment-1",
    shipment: { shipmentNumber: "SHP-0001" },
  };

  it("refuses an unknown dispute", async () => {
    expect(
      await resolveShipmentDispute({
        disputeId: "missing",
        adminId: "admin-1",
        outcome: "RESOLVED",
        resolution: "Refunded in cash",
      }),
    ).toEqual({ ok: false, error: "not_found" });
  });

  it("refuses to decide an already-closed dispute", async () => {
    for (const status of ["RESOLVED", "REJECTED", "CLOSED"]) {
      fake.dispute = { ...open, status };
      expect(
        await resolveShipmentDispute({
          disputeId: "dispute-1",
          adminId: "admin-1",
          outcome: "CLOSED",
          resolution: "Duplicate decision",
        }),
      ).toEqual({ ok: false, error: "already_resolved" });
    }
    expect(fake.disputeUpdate).toBeNull();
  });

  it("records the decision, the administrator and the audit trail", async () => {
    fake.dispute = open;
    expect(
      await resolveShipmentDispute({
        disputeId: "dispute-1",
        adminId: "admin-1",
        outcome: "CLOSED",
        resolution: "Both parties confirmed the handover off-platform.",
      }),
    ).toEqual({ ok: true, disputeId: "dispute-1" });

    expect(fake.disputeUpdate).toMatchObject({
      where: { id: "dispute-1" },
      data: {
        status: "CLOSED",
        resolution: "Both parties confirmed the handover off-platform.",
        resolvedById: "admin-1",
        resolvedAt: expect.any(Date),
      },
    });
    expect(fake.audits[0]).toMatchObject({
      action: "DELIVERY_DISPUTE_RESOLVED",
      metadata: { disputeId: "dispute-1", outcome: "CLOSED" },
    });
    expect(state.notifyUser).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-buyer",
        dedupeKey: "dispute:dispute-1:resolved",
      }),
    );
  });
});

describe("the administrator queue", () => {
  it("only lists disputes that still need attention", async () => {
    await listOpenDisputes();
    expect(fake.listWhere).toEqual({
      status: { in: ["OPEN", "UNDER_REVIEW", "AWAITING_EVIDENCE"] },
    });

    fake.listWhere = null;
    await countOpenDisputes();
    expect(fake.listWhere).toEqual({
      status: { in: ["OPEN", "UNDER_REVIEW", "AWAITING_EVIDENCE"] },
    });
  });
});
