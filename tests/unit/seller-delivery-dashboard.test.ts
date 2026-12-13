// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- Fake Prisma facade for seller dashboard tests; no database is contacted. */

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  shipments: [] as any[],
  assignments: [] as any[],
  couriers: [] as any[],
  companies: [] as any[],
  activity: [] as any[],
  calls: [] as any[],
}));

vi.mock("@/server/db/client", () => {
  function contains(haystack: string | null | undefined, needle: string): boolean {
    return (haystack ?? "").toLowerCase().includes(needle.toLowerCase());
  }

  function matchShipment(where: any, row: any): boolean {
    if (!where) return true;
    if (where.vendorId && row.vendorId !== where.vendorId) return false;
    if (where.id && row.id !== where.id) return false;
    if (where.status?.in && !where.status.in.includes(row.status)) return false;
    if (typeof where.status === "string" && row.status !== where.status) return false;
    if (where.createdAt) {
      if (where.createdAt.gte && row.createdAt < where.createdAt.gte) return false;
      if (where.createdAt.lte && row.createdAt > where.createdAt.lte) return false;
    }
    if (where.OR) {
      const matched = where.OR.some((clause: any) => {
        if (clause.shipmentNumber?.contains) {
          return contains(row.shipmentNumber, clause.shipmentNumber.contains);
        }
        if (clause.trackingNumber?.contains) {
          return contains(row.trackingNumber, clause.trackingNumber.contains);
        }
        if (clause.order?.orderNumber?.contains) {
          return contains(row.order?.orderNumber, clause.order.orderNumber.contains);
        }
        if (clause.recipientName?.contains) {
          return contains(row.recipientName, clause.recipientName.contains);
        }
        return false;
      });
      if (!matched) return false;
    }
    if (where.assignments?.none?.isActive) {
      const active = state.assignments.some(
        (assignment) => assignment.shipmentId === row.id && assignment.isActive,
      );
      if (active) return false;
    }
    return true;
  }

  function matchCourier(clause: any, row: any): boolean {
    if (clause.vendorId) return row.vendorId === clause.vendorId;
    if (clause.vendorLinks?.some?.vendorId) {
      return (row.vendorLinks ?? []).some(
        (link: any) => link.vendorId === clause.vendorLinks.some.vendorId,
      );
    }
    return false;
  }

  const db = {
    shipment: {
      findMany: async (args: any) => {
        state.calls.push({ model: "shipment", method: "findMany", args });
        const rows = state.shipments
          .filter((row) => matchShipment(args.where, row))
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        const skip = args.skip ?? 0;
        return rows.slice(skip, skip + (args.take ?? rows.length));
      },
      findFirst: async (args: any) => {
        state.calls.push({ model: "shipment", method: "findFirst", args });
        return state.shipments.find((row) => matchShipment(args.where, row)) ?? null;
      },
      count: async (args: any) => {
        state.calls.push({ model: "shipment", method: "count", args });
        return state.shipments.filter((row) => matchShipment(args.where, row)).length;
      },
      groupBy: async (args: any) => {
        state.calls.push({ model: "shipment", method: "groupBy", args });
        const rows = state.shipments.filter((row) => matchShipment(args.where, row));
        const groups = new Map<string, any[]>();
        for (const row of rows) {
          const key = String(row[args.by[0]]);
          const list = groups.get(key) ?? [];
          list.push(row);
          groups.set(key, list);
        }
        return Array.from(groups.entries()).map(([key, list]) => ({
          [args.by[0]]: key,
          _count: { _all: list.length },
          _sum: {
            deliveryFee: String(
              list.reduce((sum, row) => sum + Number(row.deliveryFee.toString()), 0).toFixed(2),
            ),
          },
        }));
      },
    },
    shipmentStatusHistory: {
      findMany: async (args: any) => {
        state.calls.push({ model: "shipmentStatusHistory", method: "findMany", args });
        const rows = state.activity
          .filter((event) => {
            const shipment = state.shipments.find((row) => row.id === event.shipment.id);
            return shipment?.vendorId === args.where.shipment.vendorId;
          })
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        return rows.slice(0, args.take ?? rows.length);
      },
    },
    shipmentAssignment: {
      findMany: async (args: any) => {
        state.calls.push({ model: "shipmentAssignment", method: "findMany", args });
        const rows = state.assignments.filter((assignment) => {
          if (args.where.shipment?.vendorId) {
            return assignment.shipment.vendorId === args.where.shipment.vendorId;
          }
          if (args.where.courier?.vendorId) {
            return assignment.courier?.vendorId === args.where.courier.vendorId;
          }
          return true;
        });
        return rows.slice(0, args.take ?? rows.length);
      },
    },
    courierProfile: {
      findMany: async (args: any) => {
        state.calls.push({ model: "courierProfile", method: "findMany", args });
        return state.couriers.filter((row) => {
          if (
            args.where.registrationSource &&
            row.registrationSource !== args.where.registrationSource
          ) {
            return false;
          }
          if (args.where.status && row.status !== args.where.status) return false;
          if (args.where.OR && !args.where.OR.some((clause: any) => matchCourier(clause, row))) {
            return false;
          }
          return true;
        });
      },
      findUnique: async (args: any) => {
        state.calls.push({ model: "courierProfile", method: "findUnique", args });
        return state.couriers.find((row) => row.id === args.where.id) ?? null;
      },
    },
    $transaction: async (callback: any) =>
      callback({
        courierProfile: {
          update: async (args: any) => {
            const row = state.couriers.find((courier) => courier.id === args.where.id);
            if (row) Object.assign(row, args.data);
            return row;
          },
        },
        auditLog: { create: async () => ({}) },
      }),
    deliveryCompany: {
      findMany: async (args: any) => {
        state.calls.push({ model: "deliveryCompany", method: "findMany", args });
        return state.companies.filter((row) => {
          if (args.where.status && row.status !== args.where.status) return false;
          return true;
        });
      },
    },
  };

  return { getDatabase: () => db };
});

import { updateManagedCourierServiceArea } from "@/server/delivery/seller-couriers";
import {
  buildVendorShipmentWhere,
  countVendorShipments,
  getVendorDeliveryStats,
  getVendorFeeSummary,
  getVendorShipment,
  listAssignableCompanies,
  listVendorAssignments,
  listVendorCourierAssignments,
  listVendorCouriers,
  listVendorRecentActivity,
  listVendorShipments,
} from "@/server/delivery/queries";

function shipment(overrides: any): any {
  return {
    id: "shp-a",
    vendorId: "vendor-a",
    shipmentNumber: "SHP-A",
    trackingNumber: null,
    status: "PENDING",
    createdAt: new Date("2026-11-01T09:00:00.000Z"),
    updatedAt: new Date("2026-11-02T09:00:00.000Z"),
    deliveryFee: "5000",
    currency: "TZS",
    recipientName: "Amina Buyer",
    order: { orderNumber: "SH-1001" },
    ...overrides,
  };
}

function assignment(overrides: any): any {
  return {
    id: "asg-a",
    shipmentId: "shp-a",
    isActive: true,
    status: "PENDING",
    createdAt: new Date("2026-11-03T09:00:00.000Z"),
    courier: { id: "courier-a", legalName: "Courier A", vendorId: "vendor-a" },
    shipment: { id: "shp-a", shipmentNumber: "SHP-A", vendorId: "vendor-a", status: "ASSIGNED" },
    ...overrides,
  };
}

beforeEach(() => {
  state.calls = [];
  state.shipments = [
    shipment({ id: "shp-a", vendorId: "vendor-a", shipmentNumber: "SHP-A" }),
    shipment({
      id: "shp-b",
      vendorId: "vendor-a",
      shipmentNumber: "SHP-B",
      status: "DELIVERED",
      recipientName: "Juma Buyer",
      order: { orderNumber: "SH-1002" },
    }),
    shipment({
      id: "shp-c",
      vendorId: "vendor-a",
      shipmentNumber: "SHP-C",
      status: "READY_FOR_PICKUP",
      createdAt: new Date("2026-11-20T09:00:00.000Z"),
    }),
    shipment({
      id: "shp-x",
      vendorId: "vendor-b",
      shipmentNumber: "SHP-X",
      status: "PENDING",
    }),
  ];
  state.assignments = [
    assignment({ id: "asg-a", shipmentId: "shp-a", isActive: true }),
    assignment({
      id: "asg-x",
      shipmentId: "shp-x",
      isActive: true,
      courier: { id: "courier-x", legalName: "Courier X", vendorId: "vendor-b" },
      shipment: { id: "shp-x", shipmentNumber: "SHP-X", vendorId: "vendor-b", status: "ASSIGNED" },
    }),
    assignment({
      id: "asg-old",
      shipmentId: "shp-b",
      isActive: false,
      status: "DECLINED",
      courier: { id: "courier-a", legalName: "Courier A", vendorId: "vendor-a" },
      shipment: { id: "shp-b", shipmentNumber: "SHP-B", vendorId: "vendor-a", status: "DELIVERED" },
    }),
  ];
  state.couriers = [
    {
      id: "courier-a",
      vendorId: "vendor-a",
      legalName: "Courier A",
      status: "APPROVED",
      registrationSource: "SELLER_MANAGED",
      vendorLinks: [],
    },
    {
      id: "courier-b",
      vendorId: "vendor-b",
      legalName: "Courier B",
      status: "APPROVED",
      registrationSource: "SELLER_MANAGED",
      vendorLinks: [],
    },
    {
      id: "courier-p",
      vendorId: null,
      legalName: "Pending Driver",
      status: "PENDING",
      registrationSource: "SELLER_MANAGED",
      vendorLinks: [{ vendorId: "vendor-a", status: "PENDING_ACTIVATION" }],
    },
  ];
  state.companies = [
    { id: "company-a", name: "Company A", status: "APPROVED" },
    { id: "company-b", name: "Company B", status: "PENDING" },
  ];
  state.activity = [
    {
      id: "event-a",
      toStatus: "PENDING",
      createdAt: new Date("2026-11-01T09:00:00.000Z"),
      shipment: { id: "shp-a", shipmentNumber: "SHP-A" },
    },
    {
      id: "event-b",
      toStatus: "DELIVERED",
      createdAt: new Date("2026-11-05T09:00:00.000Z"),
      shipment: { id: "shp-b", shipmentNumber: "SHP-B" },
    },
    {
      id: "event-x",
      toStatus: "PENDING",
      createdAt: new Date("2026-11-06T09:00:00.000Z"),
      shipment: { id: "shp-x", shipmentNumber: "SHP-X" },
    },
  ];
});

describe("seller shipment query scoping", () => {
  it("always constrains list and count queries to the session vendor", async () => {
    const rows = await listVendorShipments("vendor-a");
    expect(rows.map((row) => row.id)).toEqual(["shp-c", "shp-a", "shp-b"]);

    const total = await countVendorShipments("vendor-a");
    expect(total).toBe(3);

    const listWhere = state.calls.find(
      (call) => call.model === "shipment" && call.method === "findMany",
    )?.args.where;
    expect(listWhere.vendorId).toBe("vendor-a");
    expect(rows.some((row) => row.id === "shp-x")).toBe(false);
  });

  it("applies search, status and date filters without dropping vendor scope", async () => {
    const filters = {
      search: "SH-1002",
      statuses: ["DELIVERED"] as const,
      from: new Date("2026-10-01T00:00:00.000Z"),
      to: new Date("2026-12-01T23:59:59.999Z"),
    };

    const rows = await listVendorShipments("vendor-a", filters);
    expect(rows.map((row) => row.id)).toEqual(["shp-b"]);

    const where = buildVendorShipmentWhere("vendor-a", filters);
    expect(where.vendorId).toBe("vendor-a");
    expect(where.status).toEqual({ in: ["DELIVERED"] });
    expect(where.createdAt).toEqual({ gte: filters.from, lte: filters.to });
  });

  it("paginates with a bounded page size", async () => {
    await listVendorShipments("vendor-a", { page: 2, pageSize: 1 });
    const args = state.calls.at(-1)?.args;
    expect(args.skip).toBe(1);
    expect(args.take).toBe(1);
  });

  it("returns null when a seller requests another seller's shipment id", async () => {
    const own = await getVendorShipment("vendor-a", "shp-a");
    expect(own?.id).toBe("shp-a");

    const stolen = await getVendorShipment("vendor-b", "shp-a");
    expect(stolen).toBeNull();

    const where = state.calls.at(-1)?.args.where;
    expect(where).toEqual({ id: "shp-a", vendorId: "vendor-b" });
  });
});

describe("seller dashboard statistics", () => {
  it("counts only the seller's shipments and splits the lifecycle buckets", async () => {
    const stats = await getVendorDeliveryStats("vendor-a");

    expect(stats.total).toBe(3);
    expect(stats.pendingFulfillment).toBe(1);
    expect(stats.assigned).toBe(0);
    expect(stats.inTransit).toBe(0);
    expect(stats.delivered).toBe(1);
    expect(stats.failed).toBe(0);
    expect(stats.awaitingAssignment).toBe(1);

    const groupBy = state.calls.find((call) => call.method === "groupBy")?.args;
    expect(groupBy.where).toEqual({ vendorId: "vendor-a" });
  });

  it("returns empty collections and zero counts for a seller with no shipments", async () => {
    const rows = await listVendorShipments("vendor-empty");
    expect(rows).toEqual([]);
    expect(await countVendorShipments("vendor-empty")).toBe(0);

    const stats = await getVendorDeliveryStats("vendor-empty");
    expect(stats.total).toBe(0);
    expect(stats.pendingFulfillment).toBe(0);
    expect(stats.assigned).toBe(0);
    expect(stats.inTransit).toBe(0);
    expect(stats.delivered).toBe(0);
    expect(stats.failed).toBe(0);

    expect(await getVendorFeeSummary("vendor-empty")).toEqual([]);
    expect(await listVendorRecentActivity("vendor-empty")).toEqual([]);
    expect(await listVendorAssignments("vendor-empty")).toEqual([]);
  });

  it("summarizes applied fees per currency for the seller only", async () => {
    const fees = await getVendorFeeSummary("vendor-a");
    expect(fees).toEqual([{ currency: "TZS", totalFee: "15000.00", shipmentCount: 3 }]);

    const groupBy = state.calls.find((call) => call.method === "groupBy")?.args;
    expect(groupBy.where).toEqual({ vendorId: "vendor-a" });
  });
});

describe("seller courier and assignment isolation", () => {
  it("lists only couriers owned by or linked to the seller", async () => {
    const couriers = await listVendorCouriers("vendor-a");
    // courier-a owns the pointer, courier-p is the seller's pending activation;
    // courier-b belongs to another seller and never appears.
    expect(couriers.map((courier) => courier.id)).toEqual(["courier-a", "courier-p"]);

    const where = state.calls.at(-1)?.args.where;
    expect(where).toEqual({
      registrationSource: "SELLER_MANAGED",
      OR: [{ vendorId: "vendor-a" }, { vendorLinks: { some: { vendorId: "vendor-a" } } }],
    });

    const theirs = await listVendorCouriers("vendor-b");
    expect(theirs.map((courier) => courier.id)).toEqual(["courier-b"]);
  });

  it("lists only assignments attached to the seller's shipments", async () => {
    const assignments = await listVendorAssignments("vendor-a");
    expect(assignments.map((row) => row.id).sort()).toEqual(["asg-a", "asg-old"]);

    const where = state.calls.at(-1)?.args.where;
    expect(where).toEqual({ shipment: { vendorId: "vendor-a" } });
  });

  it("lists team assignments only for the seller's own couriers", async () => {
    const assignments = await listVendorCourierAssignments("vendor-a");
    expect(assignments.map((row) => row.id).sort()).toEqual(["asg-a", "asg-old"]);

    const where = state.calls.at(-1)?.args.where;
    expect(where).toEqual({ courier: { vendorId: "vendor-a" } });
  });

  it("recent activity excludes other sellers' shipments", async () => {
    const events = await listVendorRecentActivity("vendor-a");
    expect(events.map((event) => event.id)).toEqual(["event-b", "event-a"]);
    expect(events.some((event) => event.id === "event-x")).toBe(false);
  });

  it("rejects service-area updates for another seller's courier", async () => {
    const denied = await updateManagedCourierServiceArea("vendor-a", "user-a", "courier-b", {
      region: "Arusha",
      district: "Central",
    });
    expect(denied).toEqual({ ok: false, error: "forbidden" });
    expect(state.couriers.find((courier) => courier.id === "courier-b")?.region).toBeUndefined();

    const allowed = await updateManagedCourierServiceArea("vendor-a", "user-a", "courier-a", {
      region: "Arusha",
      district: "Central",
    });
    expect(allowed).toEqual({ ok: true });
    const updated = state.couriers.find((courier) => courier.id === "courier-a");
    expect(updated?.region).toBe("Arusha");
    expect(updated?.district).toBe("Central");
  });

  it("only offers approved delivery companies", async () => {
    const companies = await listAssignableCompanies();
    expect(companies.map((company) => company.id)).toEqual(["company-a"]);
    expect(state.calls.at(-1)?.args.where).toEqual({ status: "APPROVED" });
  });
});
