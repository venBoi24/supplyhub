// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- Fake Prisma facade; no database is contacted. */

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ db: {} as any }));

vi.mock("@/server/db/client", () => ({ getDatabase: () => state.db }));

import { reviewCourierApplication } from "@/server/delivery/couriers";

/**
 * The administrator's review action is the independent route's approval — and the
 * intervention point for a seller-managed one. Which documents gate an approval is
 * decided by the stored registration source, never by what a request claims, and the
 * decision recorded says which source it was made against.
 */

let fake: {
  app: any;
  applicationUpdates: any[];
  profileUpdates: any[];
  documents: any[];
  documentUpdates: any[];
  audits: any[];
  notifications: any[];
};

function makeDb() {
  const db: any = {
    courierApplication: {
      findUnique: async () => fake.app,
      update: async (args: any) => {
        fake.applicationUpdates.push(args);
        return fake.app;
      },
    },
    courierProfile: {
      update: async (args: any) => {
        fake.profileUpdates.push(args);
        return fake.app?.courier ?? null;
      },
    },
    courierDocument: {
      findMany: async () => fake.documents,
      update: async (args: any) => {
        fake.documentUpdates.push(args);
        return args;
      },
    },
    auditLog: { create: async (args: any) => fake.audits.push(args.data) },
    notification: {
      createMany: async (args: any) => {
        for (const row of args.data) fake.notifications.push(row);
        return { count: args.data.length };
      },
      create: async (args: any) => {
        fake.notifications.push(args.data);
        return args.data;
      },
    },
    $transaction: async (callback: any) => callback(db),
  };
  return db;
}

beforeEach(() => {
  fake = {
    app: null,
    applicationUpdates: [],
    profileUpdates: [],
    documents: [],
    documentUpdates: [],
    audits: [],
    notifications: [],
  };
  state.db = makeDb();
});

const IDENTITY_APPROVED = [
  { type: "NATIONAL_ID_FRONT", status: "APPROVED", createdAt: new Date("2026-12-01") },
  { type: "NATIONAL_ID_BACK", status: "APPROVED", createdAt: new Date("2026-12-01") },
  { type: "SELFIE", status: "APPROVED", createdAt: new Date("2026-12-01") },
];

function appWith(
  registrationSource: string,
  documents: Array<{ type: string; status: string; createdAt: Date }>,
  vehicles: Array<{ type: string; ownerType: string }> = [],
) {
  return {
    id: "application-1",
    courierId: "courier-1",
    status: "PENDING_REVIEW",
    submittedAt: new Date("2026-12-02"),
    courier: { userId: "user-driver", registrationSource, vehicles },
    documents,
  };
}

describe("reviewCourierApplication by registration source", () => {
  it("approves a seller-managed driver on the NIDA and live selfie alone", async () => {
    // PENDING captures are decision-ready here: the reviewer is the one looking at them.
    fake.app = appWith("SELLER_MANAGED", [
      { type: "NATIONAL_ID_FRONT", status: "PENDING", createdAt: new Date("2026-12-01") },
      { type: "NATIONAL_ID_BACK", status: "PENDING", createdAt: new Date("2026-12-01") },
      { type: "SELFIE", status: "PENDING", createdAt: new Date("2026-12-01") },
    ]);

    const result = await reviewCourierApplication(
      "application-1",
      "user-admin",
      "APPROVED",
      undefined,
      {
        confirmed: true,
      },
    );
    expect(result).toEqual({ ok: true });
    expect(fake.profileUpdates[0]).toMatchObject({
      data: { status: "APPROVED", approvedAt: expect.any(Date) },
    });
    expect(fake.audits[0]).toMatchObject({
      action: "COURIER_APPROVED",
      metadata: { registrationSource: "SELLER_MANAGED" },
    });
  });

  it("holds an independent applicant to already-approved documents", async () => {
    // The same PENDING captures that a seller may decide on block the independent route:
    // an administrator approves only against documents already approved.
    fake.app = appWith("INDEPENDENT", [
      { type: "NATIONAL_ID_FRONT", status: "PENDING", createdAt: new Date("2026-12-01") },
      { type: "NATIONAL_ID_BACK", status: "PENDING", createdAt: new Date("2026-12-01") },
      { type: "SELFIE", status: "PENDING", createdAt: new Date("2026-12-01") },
    ]);

    const result = await reviewCourierApplication("application-1", "user-admin", "APPROVED");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toBe("approval_documents_not_approved");
    expect(fake.profileUpdates).toHaveLength(0);
  });

  it("asks an independent motorised courier for the licence and registration too", async () => {
    fake.app = appWith("INDEPENDENT", IDENTITY_APPROVED, [
      { type: "MOTORCYCLE", ownerType: "SELF" },
    ]);

    const result = await reviewCourierApplication("application-1", "user-admin", "APPROVED");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toBe("approval_documents_not_approved");
    expect(result.blocking?.map((check) => check.type).sort()).toEqual([
      "DRIVING_LICENCE",
      "VEHICLE_REGISTRATION",
    ]);
  });

  it("approves an independent courier whose full set is approved", async () => {
    fake.app = appWith(
      "INDEPENDENT",
      [
        ...IDENTITY_APPROVED,
        { type: "DRIVING_LICENCE", status: "APPROVED", createdAt: new Date("2026-12-01") },
        { type: "VEHICLE_REGISTRATION", status: "APPROVED", createdAt: new Date("2026-12-01") },
        { type: "VEHICLE_PHOTO", status: "APPROVED", createdAt: new Date("2026-12-01") },
      ],
      [{ type: "MOTORCYCLE", ownerType: "SELF" }],
    );

    expect(
      await reviewCourierApplication("application-1", "user-admin", "APPROVED", undefined, {
        confirmed: true,
      }),
    ).toEqual({
      ok: true,
    });
    expect(fake.audits[0]).toMatchObject({
      metadata: { registrationSource: "INDEPENDENT" },
    });
  });

  it("never lets a reviewer approve their own application", async () => {
    fake.app = appWith("INDEPENDENT", IDENTITY_APPROVED);
    expect(await reviewCourierApplication("application-1", "user-driver", "APPROVED")).toEqual({
      ok: false,
      error: "self_approval_forbidden",
    });
  });

  it("requires a reason on rejection whatever the source", async () => {
    fake.app = appWith("SELLER_MANAGED", []);
    expect(await reviewCourierApplication("application-1", "user-admin", "REJECTED")).toEqual({
      ok: false,
      error: "rejection_reason_required",
    });

    expect(
      await reviewCourierApplication("application-1", "user-admin", "REJECTED", "Card unreadable"),
    ).toEqual({ ok: true });
    expect(fake.applicationUpdates[0]).toMatchObject({
      data: {
        status: "REJECTED",
        rejectionReason: "Card unreadable",
        reviewedById: "user-admin",
      },
    });
  });

  it("records the source the decision was made against", async () => {
    fake.app = appWith("SELLER_MANAGED", [
      { type: "NATIONAL_ID", status: "APPROVED", createdAt: new Date("2026-12-01") },
      { type: "SELFIE", status: "APPROVED", createdAt: new Date("2026-12-01") },
    ]);

    expect(
      await reviewCourierApplication("application-1", "user-admin", "SUSPENDED", "Late"),
    ).toEqual({
      ok: true,
    });
    expect(fake.audits[0]).toMatchObject({
      action: "COURIER_SUSPENDED",
      metadata: { registrationSource: "SELLER_MANAGED", decision: "SUSPENDED" },
    });
    expect(fake.profileUpdates[0]).toMatchObject({
      data: { status: "SUSPENDED", suspensionReason: "Late" },
    });
  });
});
