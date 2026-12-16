// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- Fake Prisma facade for unit tests; the real client is replaced so no production data is touched. */

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ db: {} as any }));

vi.mock("@/server/db/client", () => ({ getDatabase: () => state.db }));

import { OFFER_TTL_MS } from "@/features/delivery/matching-policy";
import { getShipmentMatchingState, startMatching, tickMatching } from "@/server/delivery/matching";

interface Candidate {
  id: string;
  userId: string;
  region: string;
  district: string;
  lastLatitude: number | null;
  lastLongitude: number | null;
  lastLocationAt: Date | null;
}

interface Fake {
  shipment: {
    id: string;
    status: string;
    providerType: string;
    vendorId: string;
    pickupRegion: string | null;
    dropoffRegion: string;
    pickupLatitude: number | null;
    pickupLongitude: number | null;
    shipmentNumber: string;
    vendor: { ownerId: string };
    order: { orderNumber: string };
  } | null;
  candidates: Candidate[];
  documents: {
    type: string;
    status: string;
    createdAt: Date;
    courierApplication: { courierId: string };
  }[];
  activeAssignment: {
    id: string;
    courierId: string | null;
    status: string;
    isActive: boolean;
    assignedById: string | null;
    expiresAt: Date | null;
    courier?: { legalName: string } | null;
  } | null;
  history: { courierId: string | null; status: string }[];
  busy: { courierId: string }[];
  overdue: { id: string; shipmentId: string; courierId: string | null }[];
  attempts: number;
  created: any[];
  audits: any[];
  notifications: any[];
  admins: { id: string }[];
  lastExhaustion: { metadata: unknown } | null;
  shipmentUpdates: any[];
  candidateWhere: any;
  assignmentWhere: any;
  uniqueViolation: boolean;
}

let fake: Fake;

const PICKUP = { latitude: -6.7924, longitude: 39.2083 }; // Dar es Salaam
const MINUTE = 60_000;

/** ~1.1 km north of the pickup, which puts the driver in the 3 km ring. */
function near(latOffset = 0.01) {
  return {
    lastLatitude: PICKUP.latitude + latOffset,
    lastLongitude: PICKUP.longitude,
    lastLocationAt: new Date(Date.now() - MINUTE),
  };
}

function candidate(id: string, overrides: Partial<Candidate> = {}): Candidate {
  return {
    id,
    userId: `user-${id}`,
    region: "Dar es Salaam",
    district: "Kinondoni",
    ...near(),
    ...overrides,
  };
}

function verified(courierId: string) {
  return ["NATIONAL_ID_FRONT", "NATIONAL_ID_BACK", "SELFIE"].map((type) => ({
    type,
    status: "APPROVED",
    createdAt: new Date(Date.now() - 30 * MINUTE),
    courierApplication: { courierId },
  }));
}

function makeDb() {
  const db: any = {
    shipment: {
      findUnique: async () => fake.shipment,
      findFirst: async () => fake.shipment,
      updateMany: async (args: any) => {
        fake.shipmentUpdates.push(args);
        return { count: 1 };
      },
    },
    courierProfile: {
      findMany: async (args: any) => {
        fake.candidateWhere = args.where;
        return fake.candidates.map((row) => ({ ...row, id: row.id, userId: row.userId }));
      },
      findUnique: async () => null,
    },
    courierDocument: { findMany: async () => fake.documents },
    shipmentAssignment: {
      findFirst: async () => fake.activeAssignment,
      findMany: async (args: any) => {
        fake.assignmentWhere = args.where;
        if (args.where.expiresAt) return fake.overdue;
        if (args.where.shipmentId) return fake.history.map((row) => ({ ...row, id: "hist" }));
        return fake.busy;
      },
      count: async () => fake.attempts,
      create: async (args: any) => {
        if (fake.uniqueViolation) {
          throw Object.assign(new Error("unique"), { code: "P2002" });
        }
        const row = {
          id: `assignment-${fake.created.length + 1}`,
          ...args.data,
          courier: { legalName: `Driver ${args.data.courierId}` },
        };
        fake.created.push(row);
        return row;
      },
      updateMany: async () => ({ count: 1 }),
    },
    auditLog: {
      create: async (args: any) => fake.audits.push(args.data),
      findFirst: async () => fake.lastExhaustion,
    },
    user: { findMany: async () => fake.admins },
    notification: {
      create: async (args: any) => fake.notifications.push(args.data),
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
    shipment: {
      id: "shipment-1",
      status: "READY_FOR_PICKUP",
      providerType: "SUPPLYHUB_COURIER",
      vendorId: "vendor-1",
      pickupRegion: "Dar es Salaam",
      dropoffRegion: "Dar es Salaam",
      pickupLatitude: PICKUP.latitude,
      pickupLongitude: PICKUP.longitude,
      shipmentNumber: "SHP-1",
      vendor: { ownerId: "owner-1" },
      order: { orderNumber: "ORD-1" },
    },
    candidates: [],
    documents: [],
    admins: [],
    activeAssignment: null,
    history: [],
    busy: [],
    overdue: [],
    attempts: 0,
    created: [],
    audits: [],
    notifications: [],
    lastExhaustion: null,
    shipmentUpdates: [],
    candidateWhere: null,
    assignmentWhere: null,
    uniqueViolation: false,
  };
  state.db = makeDb();
});

describe("startMatching: what may enter matching", () => {
  it("never matches a seller-delivered or self-pickup shipment", async () => {
    fake.shipment!.providerType = "SELLER";
    expect(await startMatching("shipment-1")).toEqual({ ok: false, error: "not_matchable" });
    expect(fake.created).toHaveLength(0);
  });

  it("only matches once the order is packed and ready", async () => {
    fake.shipment!.status = "PENDING";
    expect(await startMatching("shipment-1")).toEqual({ ok: false, error: "invalid_state" });
  });

  it("refuses to double-offer while an assignment is active", async () => {
    fake.activeAssignment = {
      id: "assignment-live",
      courierId: "courier-1",
      status: "PENDING",
      isActive: true,
      assignedById: null,
      expiresAt: new Date(Date.now() + OFFER_TTL_MS),
    };
    expect(await startMatching("shipment-1")).toEqual({ ok: false, error: "already_assigned" });
    expect(fake.created).toHaveLength(0);
  });

  it("asks only for approved, online, independent, active drivers", async () => {
    await startMatching("shipment-1");
    expect(fake.candidateWhere).toMatchObject({
      status: "APPROVED",
      availability: "ONLINE",
      vendorId: null,
      user: { status: "ACTIVE" },
    });
  });

  it("excludes a driver outside the pickup service area", async () => {
    fake.candidates = [candidate("courier-far", { region: "Arusha", district: "Arusha" })];
    const result = await startMatching("shipment-1");
    expect(result).toEqual({ ok: true, exhausted: true });
    expect(fake.created).toHaveLength(0);
  });

  it("excludes a driver whose identity captures are back under review", async () => {
    fake.candidates = [candidate("courier-1")];
    fake.documents = [
      ...verified("courier-1").slice(0, 2),
      {
        type: "SELFIE",
        status: "PENDING",
        createdAt: new Date(Date.now() - MINUTE),
        courierApplication: { courierId: "courier-1" },
      },
    ];
    expect(await startMatching("shipment-1")).toEqual({ ok: true, exhausted: true });
  });

  it("skips a driver already carrying an active delivery", async () => {
    fake.candidates = [candidate("courier-busy"), candidate("courier-free")];
    fake.busy = [{ courierId: "courier-busy" }];
    const result = await startMatching("shipment-1");
    expect(result.ok).toBe(true);
    expect(fake.created[0].courierId).toBe("courier-free");
  });
});

describe("startMatching: ranking and offer shape", () => {
  it("offers the nearest eligible driver first", async () => {
    fake.candidates = [
      candidate("courier-near", near(0.01)),
      candidate("courier-farther", near(0.03)),
    ];
    const result = await startMatching("shipment-1");

    expect(result).toMatchObject({ ok: true });
    expect(fake.created[0].courierId).toBe("courier-near");
    expect(fake.created[0].status).toBe("PENDING");
    expect(fake.created[0].isActive).toBe(true);
    expect(fake.created[0].assignedById).toBeNull();
    const ttl = fake.created[0].expiresAt.getTime() - Date.now();
    expect(ttl).toBeGreaterThan(OFFER_TTL_MS - 2_000);
    expect(ttl).toBeLessThanOrEqual(OFFER_TTL_MS + 2_000);
    expect(fake.shipmentUpdates.at(-1)).toMatchObject({
      where: { id: "shipment-1", status: "READY_FOR_PICKUP" },
      data: { status: "ASSIGNED" },
    });
  });

  it("records the match in the audit trail with the ring it reached", async () => {
    fake.candidates = [candidate("courier-1")];
    await startMatching("shipment-1");
    expect(fake.audits[0]).toMatchObject({
      action: "SHIPMENT_ASSIGNED",
      metadata: expect.objectContaining({ source: "auto_match", courierId: "courier-1" }),
    });
  });

  it("notifies the driver with a per-offer dedupe key", async () => {
    fake.candidates = [candidate("courier-1")];
    await startMatching("shipment-1");
    const offer = fake.notifications.find((row) => row.type === "shipment.offer");
    expect(offer).toMatchObject({
      userId: "user-courier-1",
      dedupeKey: expect.stringContaining("assignment-1"),
    });
  });

  it("records the seller's delivery-request notice before the first driver offer", async () => {
    fake.candidates = [candidate("courier-1")];
    await startMatching("shipment-1");

    const sellerIndex = fake.notifications.findIndex(
      (row) => row.type === "shipment.preparation_required" && row.userId === "owner-1",
    );
    const offerIndex = fake.notifications.findIndex((row) => row.type === "shipment.offer");
    expect(sellerIndex).toBeGreaterThanOrEqual(0);
    expect(offerIndex).toBeGreaterThan(sellerIndex);
    expect(fake.notifications[sellerIndex]).toMatchObject({
      dedupeKey: "shipment:shipment-1:preparation:owner-1",
      data: { shipmentNumber: "SHP-1", orderNumber: "ORD-1" },
    });
  });

  it("expands the search ring when the nearest ring is empty", async () => {
    // ~0.15 degrees ≈ 16.7 km: past the 13 km ring, inside the 21 km ring.
    fake.candidates = [candidate("courier-edge", near(0.15))];
    await startMatching("shipment-1");
    expect(fake.created[0].note).toBe("auto_match:ring21km");
  });

  it("falls back to service-area coverage when nobody has a fresh position", async () => {
    fake.candidates = [
      candidate("courier-1", { lastLatitude: null, lastLongitude: null, lastLocationAt: null }),
    ];
    await startMatching("shipment-1");
    expect(fake.created[0].note).toBe("auto_match:area");
  });

  it("maps a racing create to already_assigned", async () => {
    fake.candidates = [candidate("courier-1")];
    fake.uniqueViolation = true;
    expect(await startMatching("shipment-1")).toEqual({ ok: false, error: "already_assigned" });
  });
});

describe("startMatching: sequencing and exhaustion", () => {
  it("skips a driver who already declined this shipment and offers the next", async () => {
    fake.candidates = [candidate("courier-1", near(0.005)), candidate("courier-2", near(0.02))];
    fake.history = [{ courierId: "courier-1", status: "DECLINED" }];
    await startMatching("shipment-1");
    expect(fake.created[0].courierId).toBe("courier-2");
  });

  it("does not re-offer a driver whose offer lapsed during automatic advancement", async () => {
    fake.candidates = [candidate("courier-1")];
    fake.history = [{ courierId: "courier-1", status: "EXPIRED" }];
    expect(await startMatching("shipment-1")).toEqual({ ok: true, exhausted: true });
  });

  it("re-engages a lapsed driver only when the seller retries", async () => {
    fake.candidates = [candidate("courier-1")];
    fake.history = [{ courierId: "courier-1", status: "EXPIRED" }];
    const result = await startMatching("shipment-1", { retry: true });
    expect(result.ok).toBe(true);
    expect(fake.created[0].courierId).toBe("courier-1");
  });

  it("respects an explicit decline even on retry", async () => {
    fake.candidates = [candidate("courier-1")];
    fake.history = [{ courierId: "courier-1", status: "DECLINED" }];
    expect(await startMatching("shipment-1", { retry: true })).toEqual({
      ok: true,
      exhausted: true,
    });
  });

  it("does not hand a withdrawn job straight back to the driver it was taken from", async () => {
    fake.candidates = [candidate("courier-1", near(0.005)), candidate("courier-2", near(0.02))];
    fake.history = [{ courierId: "courier-1", status: "CANCELLED" }];

    await startMatching("shipment-1");

    expect(fake.created[0].courierId).toBe("courier-2");
  });

  it("returns a withdrawn driver to the pool when a human restarts the search", async () => {
    fake.candidates = [candidate("courier-1")];
    fake.history = [{ courierId: "courier-1", status: "CANCELLED" }];

    expect(await startMatching("shipment-1", { retry: true })).toMatchObject({ ok: true });
    expect(fake.created[0].courierId).toBe("courier-1");
  });

  it("announces exhaustion to the seller, escalates it to admins, leaves the shipment ready", async () => {
    fake.admins = [{ id: "admin-1" }, { id: "admin-2" }];
    const result = await startMatching("shipment-1");
    expect(result).toEqual({ ok: true, exhausted: true });
    expect(fake.created).toHaveLength(0);
    expect(fake.audits[0]).toMatchObject({
      action: "SHIPMENT_STATUS_UPDATED",
      metadata: expect.objectContaining({ reason: "matching_exhausted" }),
    });

    const seller = fake.notifications.find(
      (row) => row.userId === "owner-1" && row.type === "shipment.no_driver",
    );
    expect(seller).toMatchObject({ type: "shipment.no_driver" });

    // Only the platform can widen the driver pool, so every active administrator is told as well — and
    // each gets their own row because `notifications.dedupe_key` is unique across the table.
    const escalated = fake.notifications.filter((row) => row.userId !== "owner-1");
    expect(escalated.map((row) => row.userId).sort()).toEqual(["admin-1", "admin-2"]);
    expect(escalated[0]).toMatchObject({ type: "shipment.no_driver" });
    expect(new Set(escalated.map((row) => row.dedupeKey)).size).toBe(escalated.length);
    expect(fake.shipmentUpdates).toHaveLength(0);
  });

  it("announces the exhausted round once, not on every poll", async () => {
    fake.admins = [{ id: "admin-1" }];
    fake.lastExhaustion = { metadata: { reason: "matching_exhausted", round: 1 } };
    const result = await startMatching("shipment-1");
    expect(result).toEqual({ ok: true, exhausted: true });
    expect(fake.audits).toHaveLength(0);
    expect(fake.notifications).toHaveLength(0);
  });
});

describe("tickMatching: the server owns the 20-second clock", () => {
  it("expires an overdue system offer, reopens the shipment and offers the next driver", async () => {
    fake.overdue = [{ id: "assignment-1", shipmentId: "shipment-1", courierId: "courier-1" }];
    fake.candidates = [candidate("courier-2")];
    fake.history = [{ courierId: "courier-1", status: "EXPIRED" }];

    const result = await tickMatching();

    expect(result).toEqual({ expired: 1, offered: 1, exhausted: 0 });
    expect(fake.shipmentUpdates[0]).toMatchObject({
      where: { id: "shipment-1", status: "ASSIGNED" },
      data: { status: "READY_FOR_PICKUP" },
    });
    expect(fake.audits[0]).toMatchObject({
      metadata: expect.objectContaining({ reason: "offer_expired" }),
    });
    expect(fake.created[0].courierId).toBe("courier-2");
  });

  it("only considers system offers for expiry", async () => {
    await tickMatching();
    expect(fake.assignmentWhere).toMatchObject({
      assignedById: null,
      status: "PENDING",
      isActive: true,
    });
  });
});

describe("getShipmentMatchingState", () => {
  it("reports not applicable for a seller-delivered shipment", async () => {
    fake.shipment!.providerType = "SELLER";
    const state = await getShipmentMatchingState("vendor-1", "shipment-1");
    expect(state.applicable).toBe(false);
  });

  it("shows the live offer and its server deadline", async () => {
    const expiresAt = new Date(Date.now() + OFFER_TTL_MS);
    fake.activeAssignment = {
      id: "assignment-1",
      courierId: "courier-1",
      status: "PENDING",
      isActive: true,
      assignedById: null,
      expiresAt,
      courier: { legalName: "Amina" },
    };
    fake.attempts = 2;
    const state = await getShipmentMatchingState("vendor-1", "shipment-1");
    expect(state).toMatchObject({
      applicable: true,
      state: "offered",
      attempts: 2,
      offer: { courierName: "Amina", expiresAt: expiresAt.toISOString(), isAutomatic: true },
    });
  });

  it("reports exhausted after a round with no acceptance", async () => {
    fake.attempts = 3;
    const state = await getShipmentMatchingState("vendor-1", "shipment-1");
    expect(state).toMatchObject({ applicable: true, state: "exhausted", attempts: 3 });
  });

  it("reports searching before the first offer", async () => {
    const state = await getShipmentMatchingState("vendor-1", "shipment-1");
    expect(state).toMatchObject({ applicable: true, state: "searching", attempts: 0 });
  });
});
