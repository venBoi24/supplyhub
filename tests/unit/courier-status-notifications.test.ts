// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- Fake Prisma facade; no database is contacted. */

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  db: {} as any,
  notifyUser: vi.fn(),
  notifyAdmins: vi.fn(),
  startMatching: vi.fn(),
  /** Every write and notice in the order it happened, so "after the commit" is a fact, not a claim. */
  journal: [] as string[],
  writes: [] as { model: string; op: string; args: any }[],
}));

vi.mock("@/server/db/client", () => ({ getDatabase: () => state.db }));
vi.mock("@/lib/logging/logger", () => ({
  logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}));
vi.mock("@/server/delivery/notifications", () => ({
  notifyUser: state.notifyUser,
  notifyAdmins: state.notifyAdmins,
}));
// The matcher has its own suite. Here it is only the thing a withdrawal hands the shipment back to, and
// the thing that must never run when the withdrawal was refused.
vi.mock("@/server/delivery/matching", () => ({ startMatching: state.startMatching }));

import {
  cancelShipment,
  transitionShipment,
  withdrawAssignment,
} from "@/server/delivery/shipments";

/**
 * The party doing the run used to be looked up and then dropped: `notifyShipmentEvent` read the courier and
 * company accounts off the assignment and only ever addressed the buyer and the shop. These pin the two
 * halves of what a driver is actually owed — a status the platform changed underneath them, and a job taken
 * back after they accepted it.
 */

let shipmentRow: any;
let assignmentRow: any;

function recipients() {
  return state.notifyUser.mock.calls.map((call) => call[0] as any);
}

beforeEach(() => {
  state.journal = [];
  state.writes = [];
  state.startMatching.mockReset();
  state.startMatching.mockImplementation(async (shipmentId: string) => {
    state.journal.push(`match:${shipmentId}`);
    return { ok: true as const };
  });

  state.notifyUser.mockReset();
  state.notifyUser.mockImplementation(async (payload: any) => {
    state.journal.push(`notify:${payload.userId}`);
  });
  state.notifyAdmins.mockReset();
  state.notifyAdmins.mockResolvedValue(undefined);

  assignmentRow = {
    id: "assignment-1",
    isActive: false,
    acceptedAt: new Date("2026-12-15T10:00:00Z"),
    courier: { userId: "user-courier" },
    shipment: { shipmentNumber: "SHP-1", order: { orderNumber: "ORD-0001" } },
  };

  shipmentRow = {
    id: "shipment-1",
    status: "ASSIGNED",
    orderId: "order-1",
    shipmentNumber: "SHP-1",
    order: { customerId: "user-buyer", orderNumber: "ORD-0001" },
    vendor: { ownerId: "user-seller" },
    assignments: [assignmentRow],
  };

  state.db = {
    shipment: {
      findUnique: async () => shipmentRow,
      findMany: async () => [{ status: "CANCELLED" }],
      updateMany: async (args: any) => {
        state.writes.push({ model: "shipment", op: "updateMany", args });
        state.journal.push("write:shipment");
        // Honour the status guard the way PostgreSQL would, so an unguarded overwrite is caught here.
        const allowed: string[] | undefined = args.where?.status?.in;
        const matches = allowed ? allowed.includes(shipmentRow.status) : true;
        if (matches) shipmentRow.status = args.data.status;
        return { count: matches ? 1 : 0 };
      },
      update: async (args: any) => {
        state.writes.push({ model: "shipment", op: "update", args });
        shipmentRow = { ...shipmentRow, ...args.data };
        return shipmentRow;
      },
    },
    shipmentAssignment: {
      findFirst: async () => assignmentRow,
      update: async (args: any) => {
        state.writes.push({ model: "shipmentAssignment", op: "update", args });
        state.journal.push("write:assignment");
        return assignmentRow;
      },
      updateMany: async (args: any) => {
        state.writes.push({ model: "shipmentAssignment", op: "updateMany", args });
        return { count: 1 };
      },
    },
    shipmentStatusHistory: { create: async () => ({}) },
    vendorOrder: { findMany: async () => [], update: async () => ({}) },
    order: { findUnique: async () => ({ status: "PAID" }), update: async () => ({}) },
    auditLog: {
      create: async (args: any) => {
        state.journal.push(`audit:${args.data.action}`);
        return {};
      },
    },
    $transaction: async (callback: any) => {
      const result = await callback(state.db);
      state.journal.push("commit");
      return result;
    },
  };
});

describe("cancelShipment", () => {
  it("tells the driver who held the job, not only the buyer and the shop", async () => {
    expect(await cancelShipment("shipment-1", "user-seller", "Out of stock")).toEqual({ ok: true });

    // The buyer always hears, and the driver who held the job now does too. The shop is not on a
    // cancellation list that predates this work — it is addressed by the statuses where it has to act —
    // so that rule is left exactly as it was.
    expect(
      recipients()
        .map((row) => row.userId)
        .sort(),
    ).toEqual(["user-buyer", "user-courier"]);
    expect(recipients().every((row) => row.type === "shipment.cancelled")).toBe(true);
    // Each recipient is settled separately, and `notifications.dedupe_key` is table-wide.
    expect(new Set(recipients().map((row) => row.dedupeKey)).size).toBe(2);
  });

  it("does not tell a driver about an offer they never accepted", async () => {
    shipmentRow.assignments = [{ ...assignmentRow, acceptedAt: null }];

    await cancelShipment("shipment-1", "user-seller", "Out of stock");

    expect(recipients().map((row) => row.userId)).toEqual(["user-buyer"]);
  });
});

describe("withdrawAssignment", () => {
  it("notifies the driver whose accepted assignment was taken back", async () => {
    expect(await withdrawAssignment("shipment-1", "user-seller")).toEqual({ ok: true });

    expect(state.notifyUser).toHaveBeenCalledTimes(1);
    expect(recipients()[0]).toMatchObject({
      userId: "user-courier",
      type: "shipment.assignment_withdrawn",
      titleKey: "delivery.notifications.assignmentWithdrawn.title",
      bodyKey: "delivery.notifications.assignmentWithdrawn.body",
      dedupeKey: "shipment:shipment-1:withdrawn:assignment-1:user-courier",
      data: { shipmentNumber: "SHP-1", orderNumber: "ORD-0001" },
    });
  });

  it("writes nothing for an unanswered offer, and nothing when there is no job to withdraw", async () => {
    assignmentRow = { ...assignmentRow, acceptedAt: null };
    expect(await withdrawAssignment("shipment-1", "user-seller")).toEqual({ ok: true });
    expect(state.notifyUser).not.toHaveBeenCalled();

    assignmentRow = null;
    expect(await withdrawAssignment("shipment-1", "user-seller")).toEqual({
      ok: false,
      error: "no_active_assignment",
    });
    expect(state.notifyUser).not.toHaveBeenCalled();
  });
});

/**
 * A job taken back after it was accepted used to leave the shipment on `ACCEPTED` with nothing active on it.
 * `READY_FOR_PICKUP` is the only status the matcher reads and the only one a re-offer is allowed against, so
 * the stranded shipment could not be re-offered by anybody — not the engine and not the seller.
 */
describe("withdrawAssignment returns the shipment to the board", () => {
  function shipmentWrite() {
    return state.writes.find((w) => w.model === "shipment")?.args;
  }

  it("moves an accepted shipment back to the matchable status", async () => {
    shipmentRow.status = "ACCEPTED";

    expect(await withdrawAssignment("shipment-1", "user-seller")).toEqual({ ok: true });

    expect(shipmentWrite().where.status.in).toContain("ACCEPTED");
    expect(shipmentWrite().where.status.in).toContain("ASSIGNED");
    expect(shipmentWrite().data.status).toBe("READY_FOR_PICKUP");
    expect(shipmentRow.status).toBe("READY_FOR_PICKUP");
  });

  it("moves an offer nobody answered back too, and hands the shipment to the matcher", async () => {
    shipmentRow.status = "ASSIGNED";
    assignmentRow = { ...assignmentRow, acceptedAt: null };

    expect(await withdrawAssignment("shipment-1", "user-admin")).toEqual({ ok: true });

    expect(shipmentRow.status).toBe("READY_FOR_PICKUP");
    expect(state.startMatching).toHaveBeenCalledWith("shipment-1");
  });

  it("deactivates the assignment it withdraws", async () => {
    await withdrawAssignment("shipment-1", "user-seller");

    const write = state.writes.find((w) => w.model === "shipmentAssignment")?.args;
    expect(write.data).toMatchObject({ status: "CANCELLED", isActive: false });
    expect(write.where.id).toBe("assignment-1");
  });

  it("notifies and re-offers only after the withdrawal has committed", async () => {
    await withdrawAssignment("shipment-1", "user-seller");

    const commit = state.journal.indexOf("commit");
    expect(commit).toBeGreaterThan(-1);
    expect(state.journal.slice(0, commit)).toContain("write:assignment");
    expect(state.journal.slice(0, commit)).toContain("write:shipment");
    expect(state.journal.slice(0, commit)).toContain("audit:SHIPMENT_REASSIGNED");
    expect(state.journal.indexOf("notify:user-courier")).toBeGreaterThan(commit);
    expect(state.journal.indexOf("match:shipment-1")).toBeGreaterThan(commit);
    expect(state.journal.indexOf("match:shipment-1")).toBeGreaterThan(
      state.journal.indexOf("notify:user-courier"),
    );
  });

  it("writes nothing at all when there is no active assignment to take back", async () => {
    assignmentRow = null;

    expect(await withdrawAssignment("shipment-1", "user-seller")).toEqual({
      ok: false,
      error: "no_active_assignment",
    });
    expect(state.writes).toEqual([]);
    expect(state.journal).toEqual([]);
    expect(state.startMatching).not.toHaveBeenCalled();
  });

  it("leaves a shipment that has already moved on exactly where it is", async () => {
    shipmentRow.status = "PICKED_UP";

    expect(await withdrawAssignment("shipment-1", "user-admin")).toEqual({ ok: true });

    expect(
      shipmentRow.status,
      "the guarded write must not drag a picked-up run back to the board",
    ).toBe("PICKED_UP");
  });

  it("cannot repeat a notice or a re-offer by withdrawing the same job twice", async () => {
    expect(await withdrawAssignment("shipment-1", "user-seller")).toEqual({ ok: true });
    // The row is inactive now, which is what the live lookup returns afterwards.
    assignmentRow = null;

    expect(await withdrawAssignment("shipment-1", "user-seller")).toEqual({
      ok: false,
      error: "no_active_assignment",
    });

    expect(state.notifyUser).toHaveBeenCalledTimes(1);
    expect(state.startMatching).toHaveBeenCalledTimes(1);
  });

  it("keeps a run the platform does not deliver out of automatic matching", async () => {
    // The matcher's own guard is the reason the withdrawal can call it unconditionally: a shipment the
    // platform does not deliver is refused there and stays its seller's to re-offer by hand.
    state.startMatching.mockImplementation(async () => ({ ok: false, error: "not_matchable" }));

    expect(await withdrawAssignment("shipment-1", "user-seller")).toEqual({ ok: true });
    expect(shipmentRow.status).toBe("READY_FOR_PICKUP");
  });
});

/**
 * The driver holding the parcel is a party to a cancellation or a return in their own right: the platform
 * changed the job underneath them, so the notice follows the assignment row rather than whoever pressed the
 * button. These pin that list for the driver kinds the platform actually has.
 */
describe("cancellation and return notices for the driver holding the parcel", () => {
  it("tells the driver who accepted, alongside the buyer, each under their own key", async () => {
    shipmentRow.assignments = [{ ...assignmentRow, courier: { userId: "user-driver" } }];

    expect(await cancelShipment("shipment-1", "user-admin", "Buyer cancelled")).toEqual({
      ok: true,
    });

    expect(
      recipients()
        .map((row) => row.userId)
        .sort(),
    ).toEqual(["user-buyer", "user-driver"]);
    expect(new Set(recipients().map((row) => row.dedupeKey)).size).toBe(2);
  });

  it("tells the driver again on a return, with keys that name each recipient", async () => {
    shipmentRow.status = "FAILED";
    shipmentRow.providerType = "SUPPLYHUB_COURIER";
    shipmentRow.deliveryMethod = "DELIVERY";
    shipmentRow.assignments = [{ ...assignmentRow, courier: { userId: "user-driver" } }];

    expect(
      await transitionShipment({
        shipmentId: "shipment-1",
        to: "RETURNED",
        actorId: "user-admin",
        actorRole: "ADMIN",
      }),
    ).toEqual({ ok: true });

    const returned = recipients().filter((row) => row.type === "shipment.returned");
    // The shop is on the return list already (it has to arrange what happens to the parcel); the driver
    // carrying it is what the correction added.
    expect(returned.map((row) => row.userId).sort()).toEqual([
      "user-buyer",
      "user-driver",
      "user-seller",
    ]);
    expect(returned.map((row) => row.dedupeKey).sort()).toEqual([
      "shipment:shipment-1:RETURNED:user-buyer",
      "shipment:shipment-1:RETURNED:user-driver",
      "shipment:shipment-1:RETURNED:user-seller",
    ]);
  });

  it("addresses every recipient from a real account and never an empty one", async () => {
    shipmentRow.assignments = [{ ...assignmentRow, courier: { userId: "user-driver" } }];

    await cancelShipment("shipment-1", "user-seller", "Out of stock");

    const userIds = recipients().map((row) => row.userId);
    expect(userIds).toContain("user-driver");
    expect(userIds).not.toContain(null);
    expect(userIds).not.toContain(undefined);
  });

  it("stays silent for a run nobody accepted", async () => {
    shipmentRow.assignments = [{ ...assignmentRow, acceptedAt: null, isActive: false }];

    await cancelShipment("shipment-1", "user-admin", "Buyer cancelled");

    expect(recipients().map((row) => row.userId)).toEqual(["user-buyer"]);
  });

  it("holds one key per recipient and event, so a replay cannot stack copies", async () => {
    shipmentRow.assignments = [{ ...assignmentRow, courier: { userId: "user-driver" } }];

    expect(await cancelShipment("shipment-1", "user-admin", "Buyer cancelled")).toEqual({
      ok: true,
    });
    const firstRound = recipients()
      .map((row) => `${row.userId}|${row.dedupeKey}`)
      .sort();

    // A second cancellation of an already-cancelled shipment is refused by the state guard rather than
    // re-noticed, and the keys the first round wrote are stable, which is what `skipDuplicates` settles.
    expect(await cancelShipment("shipment-1", "user-admin", "Buyer cancelled")).toEqual({
      ok: false,
      error: "invalid_transition",
    });
    expect(
      recipients()
        .slice(firstRound.length)
        .map((row) => `${row.userId}|${row.dedupeKey}`),
    ).toEqual([]);

    shipmentRow.status = "ASSIGNED";
    expect(await cancelShipment("shipment-1", "user-admin", "Buyer cancelled")).toEqual({
      ok: true,
    });
    const secondRound = recipients()
      .slice(firstRound.length)
      .map((row) => `${row.userId}|${row.dedupeKey}`)
      .sort();
    expect(secondRound).toEqual(firstRound);
  });
});
