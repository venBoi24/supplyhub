// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- Fake Prisma facade; no database is contacted. */

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  db: {} as any,
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn() },
}));

vi.mock("@/server/db/client", () => ({ getDatabase: () => state.db }));
vi.mock("@/lib/logging/logger", () => ({ logger: state.log }));

import {
  LOCATION_RETENTION_DAYS,
  getLastLocationPing,
  isLocationSharingActive,
  pruneLocationHistory,
  pruneLocationHistoryBestEffort,
  publishCourierLocation,
} from "@/server/delivery/location";

/**
 * Live courier location is device-reported and only accepted while the parcel is on the road.
 * What is pinned here: only the actively assigned courier may publish, sharing stops once the
 * shipment leaves the in-delivery statuses, the profile keeps the latest fix and stamps consent
 * exactly once, and retention actually deletes old trail rows.
 */

let fake: {
  shipment: any;
  pingCreate: any[];
  profileUpdates: any[];
  consentUpdates: any[];
  deleteManyWhere: any;
  deleteManyCount: number;
  lastPing: any;
};

function makeDb() {
  const db: any = {
    shipment: { findUnique: async () => fake.shipment },
    shipmentLocationPing: {
      create: async (args: any) => {
        fake.pingCreate.push(args.data);
        return { id: "ping-1", ...args.data };
      },
      deleteMany: async (args: any) => {
        fake.deleteManyWhere = args.where;
        return { count: fake.deleteManyCount };
      },
      findFirst: async () => fake.lastPing,
    },
    courierProfile: {
      update: async (args: any) => {
        fake.profileUpdates.push(args);
        return {};
      },
      updateMany: async (args: any) => {
        fake.consentUpdates.push(args);
        return { count: 1 };
      },
    },
    $transaction: async (arg: any) => (Array.isArray(arg) ? Promise.all(arg) : arg(db)),
  };
  return db;
}

beforeEach(() => {
  fake = {
    shipment: {
      id: "shipment-1",
      status: "OUT_FOR_DELIVERY",
      assignments: [{ id: "assignment-1" }],
    },
    pingCreate: [],
    profileUpdates: [],
    consentUpdates: [],
    deleteManyWhere: null,
    deleteManyCount: 3,
    lastPing: null,
  };
  state.db = makeDb();
});

describe("location sharing window", () => {
  it("covers exactly the in-delivery statuses", () => {
    for (const status of [
      "PICKED_UP",
      "IN_TRANSIT",
      "OUT_FOR_DELIVERY",
      "ARRIVED_AT_DESTINATION",
    ]) {
      expect(isLocationSharingActive(status)).toBe(true);
    }
    for (const status of ["ARRIVED_AT_PICKUP", "DELIVERED", "CANCELLED", "FAILED", "RETURNED"]) {
      expect(isLocationSharingActive(status)).toBe(false);
    }
  });
});

describe("publishCourierLocation", () => {
  it("refuses an unknown shipment", async () => {
    fake.shipment = null;
    expect(
      await publishCourierLocation({
        shipmentId: "missing",
        courierId: "courier-1",
        latitude: -6.79,
        longitude: 39.2,
      }),
    ).toEqual({ ok: false, error: "not_found" });
  });

  it("refuses a courier who does not hold the active assignment", async () => {
    fake.shipment.assignments = [];
    expect(
      await publishCourierLocation({
        shipmentId: "shipment-1",
        courierId: "courier-2",
        latitude: -6.79,
        longitude: 39.2,
      }),
    ).toEqual({ ok: false, error: "forbidden" });
    expect(fake.pingCreate).toHaveLength(0);
  });

  it("stops accepting fixes once the parcel is off the road", async () => {
    fake.shipment.status = "DELIVERED";
    expect(
      await publishCourierLocation({
        shipmentId: "shipment-1",
        courierId: "courier-1",
        latitude: -6.79,
        longitude: 39.2,
      }),
    ).toEqual({ ok: false, error: "not_active" });
    expect(fake.pingCreate).toHaveLength(0);
    expect(fake.profileUpdates).toHaveLength(0);
  });

  it("appends the fix, updates the latest position and stamps consent once", async () => {
    const result = await publishCourierLocation({
      shipmentId: "shipment-1",
      courierId: "courier-1",
      latitude: -6.7924,
      longitude: 39.2083,
      accuracyMeters: 8,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.recordedAt).toBeInstanceOf(Date);

    expect(fake.pingCreate[0]).toMatchObject({
      shipmentId: "shipment-1",
      assignmentId: "assignment-1",
      courierId: "courier-1",
      latitude: -6.7924,
      longitude: 39.2083,
      accuracyMeters: 8,
    });
    expect(fake.profileUpdates[0]).toMatchObject({
      where: { id: "courier-1" },
      data: { lastLatitude: -6.7924, lastLongitude: 39.2083 },
    });
    expect(fake.consentUpdates[0]).toMatchObject({
      where: { id: "courier-1", locationConsentAt: null },
    });
  });
});

describe("location retention", () => {
  it("deletes only rows older than the retention window", async () => {
    const now = new Date("2026-12-13T12:00:00.000Z");
    expect(await pruneLocationHistory(now)).toBe(3);

    const cutoff: Date = fake.deleteManyWhere.recordedAt.lt;
    const ageDays = (now.getTime() - cutoff.getTime()) / (24 * 60 * 60 * 1000);
    expect(ageDays).toBe(LOCATION_RETENTION_DAYS);
  });

  it("reads the newest fix for a shipment", async () => {
    fake.lastPing = {
      latitude: -6.79,
      longitude: 39.2,
      accuracyMeters: 5,
      recordedAt: new Date("2026-12-13T11:00:00.000Z"),
    };
    expect(await getLastLocationPing("shipment-1")).toBe(fake.lastPing);
  });

  it("reports the pruned count to the scheduler tick", async () => {
    expect(await pruneLocationHistoryBestEffort(new Date("2026-12-13T12:00:00.000Z"))).toBe(3);
    expect(state.log.info).toHaveBeenCalledWith("delivery.location.pruned", { pruned: 3 });
  });

  it("never fails the tick when the pings table is not deployed yet", async () => {
    state.db.shipmentLocationPing.deleteMany = async () => {
      throw Object.assign(new Error("relation does not exist"), { code: "P2021" });
    };
    expect(await pruneLocationHistoryBestEffort()).toBe(0);
    expect(state.log.warn).toHaveBeenCalledWith(
      "delivery.location.prune_skipped",
      expect.objectContaining({ error: expect.stringContaining("relation does not exist") }),
    );
  });
});
