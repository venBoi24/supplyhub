// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- Fake Prisma facade; no database is contacted. */

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ db: {} as any }));

vi.mock("@/server/db/client", () => ({ getDatabase: () => state.db }));

import { reviewCourierApplication } from "@/server/delivery/couriers";

/**
 * An approval can be wrong. The reversal is the administrative path that admits it: an approved
 * file goes back to the queue, the account stops trading, and the withdrawn decision stays in the
 * audit entry rather than being overwritten. Evidence is never part of the undo — the documents
 * that supported the original approval are the same ones the next reviewer will read — and neither
 * shipments nor money move, because cancelling live work is its own decision.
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

const LIVE_DOCUMENTS = [
  { type: "NATIONAL_ID_FRONT", status: "APPROVED", createdAt: new Date("2026-12-01") },
  { type: "NATIONAL_ID_BACK", status: "APPROVED", createdAt: new Date("2026-12-01") },
  { type: "SELFIE", status: "APPROVED", createdAt: new Date("2026-12-01") },
];

function approvedApp() {
  fake.documents = LIVE_DOCUMENTS;
  fake.app = {
    id: "application-1",
    courierId: "courier-1",
    status: "APPROVED",
    submittedAt: new Date("2026-12-02"),
    reviewedAt: new Date("2026-12-03"),
    reviewedById: "user-admin-earlier",
    reviewNote: "Verified on the phone",
    rejectionReason: null,
    courier: {
      userId: "user-driver",
      registrationSource: "INDEPENDENT",
      verificationSkippedAt: null,
      vehicles: [{ type: "MOTORCYCLE", ownerType: "SELF" }],
    },
    documents: LIVE_DOCUMENTS,
  };
  return fake.app;
}

describe("reviewCourierApplication reversal", () => {
  it("refuses to return an approved file without an explicit confirmation", async () => {
    approvedApp();

    expect(
      await reviewCourierApplication("application-1", "user-admin", "PENDING_REVIEW", undefined, {
        confirmed: false,
      }),
    ).toEqual({ ok: false, error: "reversal_confirmation_required" });
    expect(fake.applicationUpdates).toHaveLength(0);
    expect(fake.profileUpdates).toHaveLength(0);
    expect(fake.audits).toHaveLength(0);
  });

  it("puts the application back in the queue and leaves the earlier decision in the audit entry", async () => {
    approvedApp();

    const result = await reviewCourierApplication(
      "application-1",
      "user-admin",
      "PENDING_REVIEW",
      "Approved in error",
      { confirmed: true },
    );
    expect(result).toEqual({ ok: true });

    // The optimistic guard means a second click cannot reverse a file that already moved.
    expect(fake.applicationUpdates[0].where).toEqual({ id: "application-1", status: "APPROVED" });
    expect(fake.applicationUpdates[0].data).toMatchObject({
      status: "PENDING_REVIEW",
      reviewedAt: null,
      reviewedById: null,
      reviewNote: null,
      rejectionReason: null,
    });
    expect(fake.profileUpdates).toEqual([
      { where: { id: "courier-1" }, data: { status: "PENDING" } },
    ]);
    expect(fake.audits[0]).toMatchObject({
      action: "COURIER_APPLICATION_REVIEW_STARTED",
      actorId: "user-admin",
      targetType: "courier",
      targetId: "courier-1",
      metadata: {
        applicationId: "application-1",
        decision: "PENDING_REVIEW",
        previousStatus: "APPROVED",
        newStatus: "PENDING_REVIEW",
        note: "Approved in error",
        previouslyReviewedAt: new Date("2026-12-03").toISOString(),
        previouslyReviewedById: "user-admin-earlier",
        previousNote: "Verified on the phone",
      },
    });
    expect(fake.notifications[0]).toMatchObject({
      type: "courier_application_pending_review",
      titleKey: "delivery.notifications.courierApplicationReturnedToReview.title",
    });
  });

  it("keeps every uploaded document and identity record on file", async () => {
    approvedApp();

    expect(
      await reviewCourierApplication("application-1", "user-admin", "PENDING_REVIEW", undefined, {
        confirmed: true,
      }),
    ).toEqual({ ok: true });
    expect(fake.documentUpdates).toHaveLength(0);
    expect(fake.documents).toEqual(LIVE_DOCUMENTS);
  });

  it("only acts on an approved application", async () => {
    for (const status of ["PENDING_REVIEW", "UNDER_REVIEW", "REJECTED", "RESUBMISSION_REQUIRED"]) {
      approvedApp();
      fake.app.status = status;
      expect(
        await reviewCourierApplication("application-1", "user-admin", "PENDING_REVIEW", undefined, {
          confirmed: true,
        }),
      ).toEqual({ ok: false, error: "invalid_state" });
    }
    expect(fake.applicationUpdates).toHaveLength(0);
  });

  it("never lets the courier reverse their own approval", async () => {
    approvedApp();

    expect(
      await reviewCourierApplication("application-1", "user-driver", "PENDING_REVIEW", undefined, {
        confirmed: true,
      }),
    ).toEqual({ ok: false, error: "self_approval_forbidden" });
    expect(fake.audits).toHaveLength(0);
  });
});
