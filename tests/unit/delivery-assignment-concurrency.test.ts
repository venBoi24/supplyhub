// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- Fake Prisma facade for unit tests; the real client is replaced so no production data is touched. */

import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ShipmentAssignmentStatus } from "@/generated/prisma/enums";

const state = vi.hoisted(() => ({ db: {} as any }));

vi.mock("@/server/db/client", () => ({ getDatabase: () => state.db }));

import {
  acceptAssignment,
  offerAssignment,
  reassignShipment,
} from "@/server/delivery/assignments";

interface Fake {
  assignment: {
    id: string;
    shipmentId: string;
    courierId: string | null;
    status: ShipmentAssignmentStatus;
    isActive: boolean;
    expiresAt: Date | null;
    acceptedAt?: Date | null;
    courier?: { userId: string } | null;
  } | null;
  courier: {
    status: string;
    region: string;
    district: string;
    vendorId: string | null;
    userId?: string;
    user: { status: string };
  } | null;
  shipment: {
    id: string;
    status: string;
    vendorId: string;
    providerType: string;
    dropoffRegion: string;
    shipmentNumber: string;
    order?: { orderNumber: string };
    vendor: { ownerId: string };
    assignments: unknown[];
  } | null;
  /** Identity rows on file for the courier, as the document table holds them. */
  identityDocuments: { type: string; status: string; createdAt: Date }[];
  audit: unknown[];
  notifications: any[];
  offerCreates: number;
  forceUpdateCount: number | null;
  uniqueViolation: boolean;
}

let fake: Fake;

/** `minutesAgo` orders captures: the newest capture of a slot is the one on file. */
function identity(...entries: readonly (readonly [string, string, number])[]) {
  fake.identityDocuments = entries.map(([type, status, minutesAgo]) => ({
    type,
    status,
    createdAt: new Date(Date.now() - minutesAgo * 60_000),
  }));
}

const VERIFIED = [
  ["NATIONAL_ID_FRONT", "APPROVED", 30],
  ["NATIONAL_ID_BACK", "APPROVED", 30],
  ["SELFIE", "APPROVED", 30],
] as const;

function makeDb() {
  const db: any = {
    courierDocument: { findMany: async () => fake.identityDocuments },
    courierProfile: {
      findUnique: async () => fake.courier,
      findFirst: async () => fake.courier,
    },
    shipment: {
      findUnique: async () => fake.shipment,
      update: async () => ({ id: fake.shipment?.id }),
      updateMany: async () => ({ count: 1 }),
    },
    shipmentAssignment: {
      findUnique: async () => fake.assignment,
      findFirst: async () => (fake.assignment?.isActive ? fake.assignment : null),
      create: async (args: any) => {
        if (fake.uniqueViolation) {
          const error = Object.assign(new Error("unique"), { code: "P2002" });
          throw error;
        }
        const id = fake.offerCreates === 0 ? "assignment-new" : `assignment-new-${fake.offerCreates + 1}`;
        fake.offerCreates += 1;
        return { id, ...args.data };
      },
      update: async (args: any) => {
        if (fake.assignment && args.where.id === fake.assignment.id && args.data.status) {
          fake.assignment.status = args.data.status;
          if ("isActive" in args.data) fake.assignment.isActive = args.data.isActive;
        }
        return { id: args.where.id };
      },
      updateMany: async (args: any) => {
        if (fake.forceUpdateCount !== null) return { count: fake.forceUpdateCount };
        const candidate = fake.assignment;
        if (
          candidate &&
          candidate.id === args.where.id &&
          candidate.status === "PENDING" &&
          candidate.isActive
        ) {
          candidate.status = args.data.status;
          if (typeof args.data.courierId === "string") candidate.courierId = args.data.courierId;
          return { count: 1 };
        }
        return { count: 0 };
      },
    },
    auditLog: { create: async (args: any) => fake.audit.push(args.data) },
    notification: {
      create: async (args: any) => {
        fake.notifications.push(args.data);
        return {};
      },
      createMany: async (args: any) => {
        fake.notifications.push(...args.data);
        return { count: args.data.length };
      },
    },
    $transaction: async (callback: any) => callback(db),
  };
  return db;
}

beforeEach(() => {
  fake = {
    assignment: {
      id: "assignment-1",
      shipmentId: "shipment-1",
      courierId: "courier-1",
      status: "PENDING",
      isActive: true,
      expiresAt: null,
    },
    courier: {
      status: "APPROVED",
      region: "Dar es Salaam",
      district: "Kinondoni",
      vendorId: null,
      userId: "user-courier-1",
      user: { status: "ACTIVE" },
    },
    shipment: {
      id: "shipment-1",
      status: "ASSIGNED",
      vendorId: "vendor-1",
      providerType: "SELLER",
      dropoffRegion: "Dar es Salaam",
      shipmentNumber: "SHP-1",
      order: { orderNumber: "ORD-1" },
      vendor: { ownerId: "owner-1" },
      assignments: [],
    },
    audit: [],
    notifications: [],
    offerCreates: 0,
    identityDocuments: [...VERIFIED].map(([type, status, minutesAgo]) => ({
      type,
      status,
      createdAt: new Date(Date.now() - minutesAgo * 60_000),
    })),
    forceUpdateCount: null,
    uniqueViolation: false,
  };
  state.db = makeDb();
});

describe("acceptAssignment concurrency and ownership", () => {
  it("accepts the offer for the named courier", async () => {
    const result = await acceptAssignment("assignment-1", "courier-1");
    expect(result).toEqual({ ok: true, shipmentId: "shipment-1" });
    expect(fake.assignment?.status).toBe("ACCEPTED");
    expect(fake.audit).toHaveLength(1);
  });

  it("rejects the second acceptance once another courier already accepted", async () => {
    await acceptAssignment("assignment-1", "courier-1");
    const second = await acceptAssignment("assignment-1", "courier-1");
    expect(second).toEqual({ ok: false, error: "already_taken" });
    expect(fake.assignment?.status).toBe("ACCEPTED");
  });

  it("returns already_taken when the conditional write loses the race", async () => {
    fake.forceUpdateCount = 0;
    const result = await acceptAssignment("assignment-1", "courier-1");
    expect(result).toEqual({ ok: false, error: "already_taken" });
  });

  it("blocks a courier who is not the named assignee", async () => {
    fake.assignment!.courierId = "courier-2";
    const result = await acceptAssignment("assignment-1", "courier-1");
    expect(result).toEqual({ ok: false, error: "not_owner" });
  });

  it("refuses an offer that names no driver, whatever else the row holds", async () => {
    // The only custody an assignment can carry is a driver, so an unaddressed row is nobody's job and
    // no acceptance may claim it on the strength of a request.
    fake.assignment!.courierId = null;
    const result = await acceptAssignment("assignment-1", "courier-1");
    expect(result).toEqual({ ok: false, error: "not_owner" });
    expect(fake.assignment?.status).toBe("PENDING");
  });

  it("expires a stale offer and refuses it", async () => {
    fake.assignment!.expiresAt = new Date(Date.now() - 60_000);
    const result = await acceptAssignment("assignment-1", "courier-1");
    expect(result).toEqual({ ok: false, error: "expired", shipmentId: "shipment-1" });
    expect(fake.assignment?.status).toBe("EXPIRED");
    expect(fake.assignment?.isActive).toBe(false);
  });

  it.each(["PENDING", "REJECTED"] as const)(
    "refuses an offer for a %s courier even if the page action is bypassed",
    async (status) => {
      fake.courier!.status = status;
      const result = await acceptAssignment("assignment-1", "courier-1");

      expect(result).toEqual({ ok: false, error: "not_approved" });
      expect(fake.assignment?.status).toBe("PENDING");
      expect(fake.assignment?.isActive).toBe(true);
    },
  );

  it("rejects a seller-managed courier that belongs to another seller", async () => {
    fake.courier!.vendorId = "vendor-2";
    const result = await acceptAssignment("assignment-1", "courier-1");
    expect(result).toEqual({ ok: false, error: "seller_mismatch" });
  });

  it("rejects unapproved couriers and inactive users", async () => {
    fake.courier!.status = "PENDING";
    expect(await acceptAssignment("assignment-1", "courier-1")).toEqual({
      ok: false,
      error: "not_approved",
    });

    fake.courier!.status = "APPROVED";
    fake.courier!.user.status = "SUSPENDED";
    expect(await acceptAssignment("assignment-1", "courier-1")).toEqual({
      ok: false,
      error: "user_inactive",
    });
  });

  it("rejects couriers outside the drop-off region", async () => {
    fake.shipment!.dropoffRegion = "Arusha";
    const result = await acceptAssignment("assignment-1", "courier-1");
    expect(result).toEqual({ ok: false, error: "out_of_area" });
  });
});

describe("identity gates new assignments", () => {
  it("accepts while every latest capture is approved", async () => {
    expect(await acceptAssignment("assignment-1", "courier-1")).toEqual({
      ok: true,
      shipmentId: "shipment-1",
    });
  });

  it.each([
    ["awaiting review", "PENDING"],
    ["rejected", "REJECTED"],
    ["asked to be replaced", "RESUBMISSION_REQUIRED"],
    ["expired", "EXPIRED"],
  ])(
    "refuses an offer while a newer capture is %s, even if an older one was approved",
    async (_, status) => {
      identity(
        ["NATIONAL_ID_FRONT", "APPROVED", 60],
        ["NATIONAL_ID_BACK", "APPROVED", 60],
        ["SELFIE", "APPROVED", 60],
        ["SELFIE", status, 5],
      );

      const result = await acceptAssignment("assignment-1", "courier-1");

      expect(result).toEqual({ ok: false, error: "identity_unverified" });
      expect(fake.assignment?.status).toBe("PENDING");
      expect(fake.assignment?.isActive).toBe(true);
      expect(fake.audit).toHaveLength(0);
    },
  );

  it("does not let an approved courier with no identity on file take a delivery", async () => {
    identity();

    expect(await acceptAssignment("assignment-1", "courier-1")).toEqual({
      ok: false,
      error: "identity_unverified",
    });
  });

  it("keeps a courier verified the legacy way eligible", async () => {
    identity(["NATIONAL_ID", "APPROVED", 90]);

    expect(await acceptAssignment("assignment-1", "courier-1")).toEqual({
      ok: true,
      shipmentId: "shipment-1",
    });
  });

  it("refuses to create an offer for a courier back under review", async () => {
    fake.shipment!.status = "READY_FOR_PICKUP";
    identity(
      ["NATIONAL_ID_FRONT", "APPROVED", 60],
      ["NATIONAL_ID_BACK", "APPROVED", 60],
      ["SELFIE", "PENDING", 2],
    );

    const result = await offerAssignment({
      shipmentId: "shipment-1",
      courierId: "courier-1",
      assignedById: "user-1",
    });

    expect(result).toEqual({ ok: false, error: "identity_unverified" });
    expect(fake.audit).toHaveLength(0);
  });
});

describe("offerAssignment safety", () => {
  it("requires a driver target", async () => {
    expect(await offerAssignment({ shipmentId: "shipment-1", assignedById: "user-1" })).toEqual({
      ok: false,
      error: "invalid_target",
    });
    expect(
      await offerAssignment({
        shipmentId: "shipment-1",
        courierId: null,
        assignedById: "user-1",
      }),
    ).toEqual({ ok: false, error: "invalid_target" });
  });

  it("refuses a seller-managed courier from another vendor before creating a row", async () => {
    fake.shipment!.status = "READY_FOR_PICKUP";
    fake.courier!.vendorId = "vendor-2";
    const result = await offerAssignment({
      shipmentId: "shipment-1",
      courierId: "courier-1",
      assignedById: "user-1",
    });
    expect(result).toEqual({ ok: false, error: "seller_mismatch" });
  });

  it("refuses a seller-initiated offer of an independent courier", async () => {
    fake.shipment!.status = "READY_FOR_PICKUP";
    const result = await offerAssignment({
      shipmentId: "shipment-1",
      courierId: "courier-1",
      assignedById: "user-1",
      sellerInitiated: true,
    });
    expect(result).toEqual({ ok: false, error: "seller_mismatch" });
  });

  it("refuses a seller-initiated manual offer on a SupplyHub courier shipment", async () => {
    fake.shipment!.status = "READY_FOR_PICKUP";
    fake.shipment!.providerType = "SUPPLYHUB_COURIER";
    const result = await offerAssignment({
      shipmentId: "shipment-1",
      courierId: "courier-1",
      assignedById: "user-1",
      sellerInitiated: true,
    });
    expect(result).toEqual({ ok: false, error: "matching_managed" });
  });

  it("maps a concurrent duplicate offer to already_assigned", async () => {
    fake.shipment!.status = "READY_FOR_PICKUP";
    fake.uniqueViolation = true;
    const result = await offerAssignment({
      shipmentId: "shipment-1",
      courierId: "courier-1",
      assignedById: "user-1",
    });
    expect(result).toEqual({ ok: false, error: "already_assigned" });
  });

  it("creates an offer for an approved independent courier in area", async () => {
    fake.shipment!.status = "READY_FOR_PICKUP";
    const result = await offerAssignment({
      shipmentId: "shipment-1",
      courierId: "courier-1",
      assignedById: "user-1",
    });
    expect(result).toEqual({ ok: true, id: "assignment-new" });
  });
});

describe("assignment notices are scoped to the assignment", () => {
  it("writes a new driver offer notice for a re-offer with its own assignment key", async () => {
    fake.shipment!.status = "READY_FOR_PICKUP";
    await offerAssignment({
      shipmentId: "shipment-1",
      courierId: "courier-1",
      assignedById: "user-1",
    });
    await offerAssignment({
      shipmentId: "shipment-1",
      courierId: "courier-1",
      assignedById: "user-1",
    });

    const offers = fake.notifications.filter((row) => row.type === "shipment.offer");
    expect(offers).toHaveLength(2);
    expect(offers[0]).toMatchObject({
      dedupeKey: "shipment:shipment-1:offer:user-courier-1:assignment-new",
      data: { shipmentNumber: "SHP-1", orderNumber: "ORD-1" },
    });
    expect(offers[1].dedupeKey).not.toBe(offers[0].dedupeKey);
  });

  it("scopes the seller's driver-assigned notice to the accepted assignment", async () => {
    await acceptAssignment("assignment-1", "courier-1");
    const matched = fake.notifications.find((row) => row.type === "shipment.matched");
    expect(matched).toMatchObject({
      userId: "owner-1",
      dedupeKey: "shipment:shipment-1:matched:courier-1:assignment-1",
    });
  });

  it("tells an accepted driver when an administrator reassigns, and offers the replacement", async () => {
    fake.shipment!.status = "ACCEPTED";
    fake.assignment!.status = "ACCEPTED";
    fake.assignment!.acceptedAt = new Date("2026-12-16T09:00:00Z");
    fake.assignment!.courier = { userId: "user-displaced" };

    expect(await reassignShipment("shipment-1", "courier-1", "admin-1", "Customer asked")).toEqual({
      ok: true,
    });

    const withdrawn = fake.notifications.find(
      (row) => row.type === "shipment.assignment_withdrawn",
    );
    expect(withdrawn).toMatchObject({
      userId: "user-displaced",
      dedupeKey: "shipment:shipment-1:withdrawn:assignment-1:user-displaced",
      data: { shipmentNumber: "SHP-1", orderNumber: "ORD-1" },
    });
    const offer = fake.notifications.find((row) => row.type === "shipment.offer");
    expect(offer).toMatchObject({
      userId: "user-courier-1",
      dedupeKey: "shipment:shipment-1:offer:user-courier-1:assignment-new",
    });
    expect(fake.assignment?.status).toBe("CANCELLED");
    expect(fake.assignment?.isActive).toBe(false);
  });

  it("stays silent towards a driver whose unanswered offer was simply replaced", async () => {
    fake.shipment!.status = "ASSIGNED";
    fake.assignment!.acceptedAt = null;
    fake.assignment!.courier = { userId: "user-unanswered" };

    await reassignShipment("shipment-1", "courier-1", "admin-1");

    expect(fake.notifications.some((row) => row.type === "shipment.assignment_withdrawn")).toBe(
      false,
    );
    expect(fake.notifications.filter((row) => row.type === "shipment.offer")).toHaveLength(1);
  });
});
