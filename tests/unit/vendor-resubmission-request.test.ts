// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * An administrator asking for a specific capture again.
 *
 * This is the decision the spec insists is not a rejection: one named document goes back to the
 * seller, the rest of the pack stays with the review team, and the audit trail says who asked and
 * why. The fake below is a small in-memory copy of the three tables the function touches, with a
 * transaction that really rolls back, so the interesting properties are behaviour rather than
 * asserted call shapes.
 */

interface DocRow extends Record<string, unknown> {
  id: string;
  vendorId: string;
  status: string;
  deletedAt: Date | null;
  reviewNote: string | null;
  reviewedAt: Date | null;
  reviewedById: string | null;
}

interface VendorRow extends Record<string, unknown> {
  id: string;
  ownerId: string;
  status: string;
  verificationStatus: string;
  verificationSubmittedAt: Date | null;
  reviewNote: string | null;
  reviewedAt: Date | null;
  reviewedById: string | null;
}

const data = vi.hoisted(() => ({
  docs: [] as Record<string, unknown>[],
  vendors: [] as Record<string, unknown>[],
  audit: [] as Record<string, unknown>[],
  notifications: [] as Record<string, unknown>[],
  /** Set to 0 to make the guarded vendor write lose, the way a second administrator would. */
  reopenCount: 1,
}));

function matches(row: Record<string, unknown>, where: Record<string, unknown>): boolean {
  return Object.entries(where).every(([key, condition]) => {
    const value = row[key];

    if (condition === null) return value === null;

    if (condition && typeof condition === "object" && !Array.isArray(condition)) {
      const ops = condition as { in?: unknown[]; gt?: Date; lt?: Date };

      if (ops.in) return ops.in.includes(value);
      if (ops.gt) return (value as Date) > ops.gt;
      if (ops.lt) return (value as Date) < ops.lt;
    }

    return value === condition;
  });
}

function clone<T>(rows: T[]): T[] {
  return rows.map((row) => ({ ...row }));
}

const transactionClient = {
  vendorDocument: {
    updateMany: async ({
      where,
      data: patch,
    }: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }) => {
      const hits = data.docs.filter((row) => matches(row, where));
      hits.forEach((row) => Object.assign(row, patch));
      return { count: hits.length };
    },
    findMany: async ({ where }: { where: Record<string, unknown> }) =>
      data.docs.filter((row) => matches(row, where)),
  },
  vendor: {
    updateMany: async ({
      where,
      data: patch,
    }: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }) => {
      if (data.reopenCount !== 1) return { count: 0 };

      const hits = data.vendors.filter((row) => matches(row, where));
      hits.forEach((row) => Object.assign(row, patch));
      return { count: hits.length };
    },
  },
  auditLog: {
    create: async ({ data: row }: { data: Record<string, unknown> }) => {
      data.audit.push(row);
      return row;
    },
  },
};

vi.mock("@/server/db/client", () => ({
  getDatabase: () => ({
    vendor: {
      findUnique: async ({ where }: { where: { id?: string; ownerId?: string } }) =>
        data.vendors.find((row) =>
          where.id ? row.id === where.id : row.ownerId === where.ownerId,
        ) ?? null,
    },
    $transaction: async (callback: (tx: unknown) => Promise<unknown>) => {
      const docsBefore = clone(data.docs);
      const vendorsBefore = clone(data.vendors);
      const auditBefore = [...data.audit];

      try {
        return await callback(transactionClient);
      } catch (error) {
        data.docs = docsBefore;
        data.vendors = vendorsBefore;
        data.audit = auditBefore;
        throw error;
      }
    },
  }),
}));

vi.mock("@/server/delivery/notifications", () => ({
  notifyUser: async (input: Record<string, unknown>) => {
    data.notifications.push(input);
  },
}));

vi.mock("@/server/storage/object-storage", () => ({
  getStorage: () => ({ put: vi.fn(), get: vi.fn(), remove: vi.fn() }),
}));

vi.mock("@/lib/logging/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { requestVendorResubmission } from "@/server/vendors/documents";

const REVIEWER = "admin-1";
const SELLER = "user-seller-1";

function inReviewQueue() {
  data.vendors = [
    {
      id: "vendor-1",
      ownerId: SELLER,
      status: "PENDING",
      verificationStatus: "PENDING_REVIEW",
      verificationSubmittedAt: new Date("2026-12-07T09:00:00.000Z"),
      reviewNote: null,
      reviewedAt: null,
      reviewedById: null,
    },
  ];
  data.docs = [
    {
      id: "doc-front",
      vendorId: "vendor-1",
      status: "PENDING",
      deletedAt: null,
      reviewNote: null,
      reviewedAt: null,
      reviewedById: null,
    },
    {
      id: "doc-licence",
      vendorId: "vendor-1",
      status: "PENDING",
      deletedAt: null,
      reviewNote: null,
      reviewedAt: null,
      reviewedById: null,
    },
    {
      id: "doc-selfie",
      vendorId: "vendor-1",
      status: "PENDING",
      deletedAt: null,
      reviewNote: null,
      reviewedAt: null,
      reviewedById: null,
    },
    // A capture of another shop that happens to be named in the request.
    {
      id: "doc-other",
      vendorId: "vendor-2",
      status: "PENDING",
      deletedAt: null,
      reviewNote: null,
      reviewedAt: null,
      reviewedById: null,
    },
    // An old copy of the same slot, superseded when the seller uploaded a better one.
    {
      id: "doc-retired",
      vendorId: "vendor-1",
      status: "PENDING",
      deletedAt: new Date("2026-12-06T09:00:00.000Z"),
      reviewNote: null,
      reviewedAt: null,
      reviewedById: null,
    },
    // A capture another reviewer already answered.
    {
      id: "doc-decided",
      vendorId: "vendor-1",
      status: "APPROVED",
      deletedAt: null,
      reviewNote: "Clear",
      reviewedAt: new Date("2026-12-07T10:00:00.000Z"),
      reviewedById: "admin-2",
    },
  ];
}

function doc(id: string): DocRow {
  return data.docs.find((row) => row.id === id) as unknown as DocRow;
}

function vendor(): VendorRow {
  return data.vendors[0] as unknown as VendorRow;
}

beforeEach(() => {
  data.docs = [];
  data.vendors = [];
  data.audit = [];
  data.notifications = [];
  data.reopenCount = 1;
  inReviewQueue();
});

describe("requestVendorResubmission", () => {
  it("refuses to send a pack back without saying why", async () => {
    const outcome = await requestVendorResubmission({
      vendorId: "vendor-1",
      reviewerId: REVIEWER,
      documentIds: ["doc-selfie"],
      reason: "   ",
    });

    expect(outcome).toEqual({ ok: false, error: "reason_required" });
    expect(doc("doc-selfie").status).toBe("PENDING");
  });

  it("refuses a request that names no capture", async () => {
    await expect(
      requestVendorResubmission({
        vendorId: "vendor-1",
        reviewerId: REVIEWER,
        documentIds: ["", ""],
        reason: "The face photo is too blurry to read.",
      }),
    ).resolves.toEqual({ ok: false, error: "nothing_selected" });
  });

  it("says the application is already answered when the shop left the queue", async () => {
    (vendor() as Record<string, unknown>).status = "APPROVED";

    await expect(
      requestVendorResubmission({
        vendorId: "vendor-1",
        reviewerId: REVIEWER,
        documentIds: ["doc-selfie"],
        reason: "Please take the face photo again.",
      }),
    ).resolves.toEqual({ ok: false, error: "already_decided" });
    expect(doc("doc-selfie").status).toBe("PENDING");
  });

  it("does not invent a shop", async () => {
    await expect(
      requestVendorResubmission({
        vendorId: "vendor-missing",
        reviewerId: REVIEWER,
        documentIds: ["doc-selfie"],
        reason: "Please take the face photo again.",
      }),
    ).resolves.toEqual({ ok: false, error: "not_found" });
  });

  it("marks every live capture of this shop that the administrator named, decided or not", async () => {
    const outcome = await requestVendorResubmission({
      vendorId: "vendor-1",
      reviewerId: REVIEWER,
      documentIds: ["doc-selfie", "doc-other", "doc-retired", "doc-decided", "doc-selfie"],
      reason: "The face photo is too blurry to read.",
    });

    expect(outcome).toEqual({ ok: true, documentCount: 2, ownerId: SELLER });

    const selfie = doc("doc-selfie");
    expect(selfie.status).toBe("RESUBMISSION_REQUIRED");
    expect(selfie.reviewNote).toBe("The face photo is too blurry to read.");
    expect(selfie.reviewedById).toBe(REVIEWER);
    expect(selfie.reviewedAt).toBeInstanceOf(Date);

    // A capture another reviewer already approved is askable too, and now carries this request's note.
    expect(doc("doc-decided")).toMatchObject({
      status: "RESUBMISSION_REQUIRED",
      reviewNote: "The face photo is too blurry to read.",
      reviewedById: REVIEWER,
    });

    // Everything outside this shop's live pack stays exactly where it was.
    expect(doc("doc-licence").status).toBe("PENDING");
    expect(doc("doc-front").status).toBe("PENDING");
    expect(doc("doc-other").status).toBe("PENDING");
    expect(doc("doc-retired").status).toBe("PENDING");
  });

  it("reopens the step so the seller can send the named capture again", async () => {
    await requestVendorResubmission({
      vendorId: "vendor-1",
      reviewerId: REVIEWER,
      documentIds: ["doc-selfie"],
      reason: "Please take the face photo again in better light.",
    });

    expect(vendor()).toMatchObject({
      status: "ONBOARDING",
      verificationStatus: "RESUBMISSION_REQUIRED",
      reviewNote: "Please take the face photo again in better light.",
      reviewedById: REVIEWER,
    });
    // Cleared, because the pack is no longer with the review team.
    expect(vendor().verificationSubmittedAt).toBeNull();
  });

  it("records who asked, for which shop, and why", async () => {
    await requestVendorResubmission({
      vendorId: "vendor-1",
      reviewerId: REVIEWER,
      documentIds: ["doc-front", "doc-selfie"],
      reason: "Both scans are unreadable.",
    });

    expect(data.audit).toHaveLength(1);
    expect(data.audit[0]).toMatchObject({
      actorId: REVIEWER,
      action: "VENDOR_RESUBMISSION_REQUESTED",
      targetType: "vendor",
      targetId: "vendor-1",
    });
    expect(data.audit[0]!.metadata).toMatchObject({
      documents: 2,
      reason: "Both scans are unreadable.",
    });
  });

  it("notifies the seller who owns the shop", async () => {
    await requestVendorResubmission({
      vendorId: "vendor-1",
      reviewerId: REVIEWER,
      documentIds: ["doc-selfie"],
      reason: "Please take the face photo again.",
    });

    expect(data.notifications).toHaveLength(1);
    expect(data.notifications[0]).toMatchObject({
      userId: SELLER,
      type: "vendor_resubmission_requested",
    });
  });

  it("rolls the capture marks back when another administrator decided first", async () => {
    data.reopenCount = 0;

    await expect(
      requestVendorResubmission({
        vendorId: "vendor-1",
        reviewerId: REVIEWER,
        documentIds: ["doc-selfie"],
        reason: "Please take the face photo again.",
      }),
    ).resolves.toEqual({ ok: false, error: "already_decided" });

    expect(doc("doc-selfie").status).toBe("PENDING");
    expect(vendor().status).toBe("PENDING");
    expect(data.audit).toHaveLength(0);
    expect(data.notifications).toHaveLength(0);
  });

  it("sends an already-approved capture back without approving the shop around it", async () => {
    const outcome = await requestVendorResubmission({
      vendorId: "vendor-1",
      reviewerId: REVIEWER,
      documentIds: ["doc-decided"],
      reason: "This scan was ticked too quickly; please photograph it again.",
    });

    expect(outcome).toEqual({ ok: true, documentCount: 1, ownerId: SELLER });
    expect(doc("doc-decided")).toMatchObject({
      status: "RESUBMISSION_REQUIRED",
      reviewedById: REVIEWER,
    });
    // The pack was fully decided, and asking again reopens the step. It never opens the studio.
    expect(vendor()).toMatchObject({
      status: "ONBOARDING",
      verificationStatus: "RESUBMISSION_REQUIRED",
    });
  });

  it("changes nothing when every named capture has been retired", async () => {
    await expect(
      requestVendorResubmission({
        vendorId: "vendor-1",
        reviewerId: REVIEWER,
        documentIds: ["doc-retired"],
        reason: "This copy was replaced before the pack was submitted.",
      }),
    ).resolves.toEqual({ ok: false, error: "nothing_selected" });

    expect(doc("doc-retired").status).toBe("PENDING");
    expect(vendor()).toMatchObject({ status: "PENDING", verificationStatus: "PENDING_REVIEW" });
    expect(data.audit).toHaveLength(0);
    expect(data.notifications).toHaveLength(0);
  });
});
