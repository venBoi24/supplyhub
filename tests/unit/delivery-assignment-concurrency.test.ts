// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- Fake Prisma facade for unit tests; the real client is replaced so no production data is touched. */

import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ShipmentAssignmentStatus } from "@/generated/prisma/enums";

const state = vi.hoisted(() => ({ db: {} as any }));

vi.mock("@/server/db/client", () => ({ getDatabase: () => state.db }));

import {
  acceptAssignment,
  assignCompanyAssignmentToDriver,
  offerAssignment,
} from "@/server/delivery/assignments";

interface Fake {
  assignment: {
    id: string;
    shipmentId: string;
    courierId: string | null;
    companyId: string | null;
    status: ShipmentAssignmentStatus;
    isActive: boolean;
    expiresAt: Date | null;
  } | null;
  courier: {
    status: string;
    region: string;
    district: string;
    vendorId: string | null;
    user: { status: string };
  } | null;
  company: { status: string } | null;
  driverLink: { status: string } | null;
  shipment: {
    id: string;
    status: string;
    vendorId: string;
    providerType: string;
    dropoffRegion: string;
    shipmentNumber: string;
    vendor: { ownerId: string };
    assignments: unknown[];
  } | null;
  /** Identity rows on file for the courier, as the document table holds them. */
  identityDocuments: { type: string; status: string; createdAt: Date }[];
  audit: unknown[];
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
    deliveryCompany: { findUnique: async () => fake.company },
    deliveryCompanyDriver: { findUnique: async () => fake.driverLink },
    shipment: {
      findUnique: async () => fake.shipment,
      update: async () => ({ id: fake.shipment?.id }),
      updateMany: async () => ({ count: 1 }),
    },
    shipmentAssignment: {
      findUnique: async () => fake.assignment,
      create: async (args: any) => {
        if (fake.uniqueViolation) {
          const error = Object.assign(new Error("unique"), { code: "P2002" });
          throw error;
        }
        return { id: "assignment-new", ...args.data };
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
      create: async () => ({}),
      createMany: async () => ({ count: 1 }),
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
      companyId: null,
      status: "PENDING",
      isActive: true,
      expiresAt: null,
    },
    courier: {
      status: "APPROVED",
      region: "Dar es Salaam",
      district: "Kinondoni",
      vendorId: null,
      user: { status: "ACTIVE" },
    },
    company: { status: "APPROVED" },
    driverLink: { status: "ACTIVE" },
    shipment: {
      id: "shipment-1",
      status: "ASSIGNED",
      vendorId: "vendor-1",
      providerType: "SELLER",
      dropoffRegion: "Dar es Salaam",
      shipmentNumber: "SHP-1",
      vendor: { ownerId: "owner-1" },
      assignments: [],
    },
    audit: [],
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

  it("lets an active driver of an approved company accept a company offer", async () => {
    fake.assignment!.courierId = null;
    fake.assignment!.companyId = "company-1";
    const result = await acceptAssignment("assignment-1", "courier-1");
    expect(result).toEqual({ ok: true, shipmentId: "shipment-1" });
    expect(fake.assignment?.courierId).toBe("courier-1");
  });

  it("blocks an inactive company driver", async () => {
    fake.assignment!.courierId = null;
    fake.assignment!.companyId = "company-1";
    fake.driverLink = { status: "SUSPENDED" };
    const result = await acceptAssignment("assignment-1", "courier-1");
    expect(result).toEqual({ ok: false, error: "not_owner" });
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

  it("refuses to hand a company delivery to a driver back under review", async () => {
    fake.assignment = {
      id: "assignment-1",
      shipmentId: "shipment-1",
      courierId: null,
      companyId: "company-1",
      status: "PENDING",
      isActive: true,
      expiresAt: null,
    };
    identity(
      ["NATIONAL_ID_FRONT", "APPROVED", 60],
      ["NATIONAL_ID_BACK", "APPROVED", 60],
      ["SELFIE", "RESUBMISSION_REQUIRED", 1],
    );

    const blocked = await assignCompanyAssignmentToDriver(
      "company-1",
      "user-1",
      "assignment-1",
      "courier-1",
    );
    expect(blocked).toEqual({ ok: false, error: "identity_unverified" });
    expect(fake.audit).toHaveLength(0);

    identity(...VERIFIED);
    expect(
      await assignCompanyAssignmentToDriver("company-1", "user-1", "assignment-1", "courier-1"),
    ).toEqual({ ok: true });
  });
});

describe("offerAssignment safety", () => {
  it("requires exactly one target", async () => {
    expect(await offerAssignment({ shipmentId: "shipment-1", assignedById: "user-1" })).toEqual({
      ok: false,
      error: "invalid_target",
    });
    expect(
      await offerAssignment({
        shipmentId: "shipment-1",
        courierId: "courier-1",
        companyId: "company-1",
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

  it("refuses to offer to an unapproved company", async () => {
    fake.shipment!.status = "READY_FOR_PICKUP";
    fake.company = { status: "PENDING" };
    const result = await offerAssignment({
      shipmentId: "shipment-1",
      companyId: "company-1",
      assignedById: "user-1",
    });
    expect(result).toEqual({ ok: false, error: "company_not_approved" });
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
