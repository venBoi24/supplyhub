// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- Focused Prisma/storage doubles; no database is contacted. */

import { createHash } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  db: {} as any,
  stored: [] as string[],
  deleted: [] as string[],
  audit: [] as any[],
  created: [] as any[],
  updates: [] as any[],
  transactionFails: false,
  /** Identity rows the cycle reads: `reviewedAt` is the administrator decision. */
  identityDocs: [] as { type: string; reviewedAt: Date | null; contentHash: string; id: string }[],
  /** Audit rows of earlier identity submissions, oldest first. */
  uploadAudits: [] as { createdAt: Date; metadata: any }[],
}));

vi.mock("@/server/db/client", () => ({ getDatabase: () => state.db }));

vi.mock("@/server/storage/object-storage", () => ({
  getStorage: () => ({
    put: async (key: string) => {
      state.stored.push(key);
    },
    delete: async (key: string) => {
      state.deleted.push(key);
    },
    get: async () => null,
  }),
}));

vi.mock("@/server/audit/audit-log", () => ({
  recordAuditEvent: async (_client: unknown, input: any) => {
    state.audit.push(input);
  },
}));

import { submitIdentityVerification } from "@/server/delivery/identity";
import { reviewDocument } from "@/server/delivery/documents";
import type { DeliveryDocumentType } from "@/generated/prisma/enums";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);

/** Distinct bytes per capture so every file has its own content hash. */
function file(type: DeliveryDocumentType, variant = 1) {
  // Trailing bytes sit behind the signature every validator reads.
  const bytes = new Uint8Array([...JPEG, variant, type.length]);
  return { type, filename: "capture.jpg", contentType: "image/jpeg", bytes };
}

/** `variant` separates one whole capture set from another. */
function completeFiles(variant = 1) {
  return [
    file("NATIONAL_ID_FRONT", variant),
    file("NATIONAL_ID_BACK", variant),
    file("SELFIE", variant),
  ];
}

const APPLICATION_ID = "9b0f2f3c-1c1f-4f5a-9a2b-7c1d2e3f4a5b";
const COURIER_ID = "1a1b1c1d-1e1f-4a2b-8c3d-4e5f6a7b8c9d";
const ACTOR_ID = "2b2c2d2e-2f30-4a1b-9c3d-4e5f6a7b8c9d";
const T0 = new Date("2026-01-01T09:00:00.000Z");

function submit(variant = 1) {
  return submitIdentityVerification({
    courierId: COURIER_ID,
    applicationId: APPLICATION_ID,
    actorId: ACTOR_ID,
    files: completeFiles(variant),
  });
}

/** What a committed earlier submission leaves behind. */
function givenSubmission(index: number, variant = index + 1, at = T0) {
  const files = completeFiles(variant);
  for (const [position, capture] of files.entries()) {
    state.identityDocs.push({
      id: `old-${index}-${position}`,
      type: capture.type,
      contentHash: hashOf(capture.bytes),
      reviewedAt: null,
    });
  }
  state.uploadAudits.push({
    createdAt: at,
    metadata: {
      source: "identity_verification",
      documentIds: [0, 1, 2].map((position) => `old-${index}-${position}`),
    },
  });
}

/** An administrator decided on one capture at `at`. */
function givenDecision(at: Date) {
  const first = state.identityDocs[0];
  if (!first) throw new Error("no capture to decide on");
  first.reviewedAt = at;
}

/** The server digests bytes with SHA-256; fixtures must match that digest. */
const hashOf = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

function installDatabase() {
  const count = vi.fn(async ({ where }: any) => {
    const since = where?.createdAt?.gt as Date | undefined;
    return state.uploadAudits.filter((row) => !since || row.createdAt > since).length;
  });
  const findMany = vi.fn(async ({ select }: any) =>
    select?.reviewedAt
      ? state.identityDocs.map((document) => ({ reviewedAt: document.reviewedAt }))
      : state.identityDocs.map(({ id, type, contentHash }) => ({ id, type, contentHash })),
  );

  const auditLog = { count, findMany: vi.fn(async () => state.uploadAudits) };

  state.db = {
    courierApplication: {
      findFirst: vi.fn(async () => ({ id: APPLICATION_ID })),
    },
    courierDocument: {
      findUnique: vi.fn(async () => ({ id: "doc-1", status: "PENDING" })),
      findMany,
    },
    auditLog,
    $transaction: vi.fn(async (fn: any) => {
      if (state.transactionFails) throw new Error("db unavailable");
      return fn({
        $queryRaw: vi.fn(async () => [{ id: APPLICATION_ID }]),
        courierDocument: {
          create: vi.fn(async ({ data }: any) => {
            const row = { id: `doc-${state.created.length + 1}`, ...data };
            state.created.push(row);
            return row;
          }),
          findMany,
          update: vi.fn(async ({ data }: any) => {
            state.updates.push(data);
            return { id: "doc-1", ...data };
          }),
        },
        auditLog,
      });
    }),
  };
}

beforeEach(() => {
  state.stored = [];
  state.deleted = [];
  state.audit = [];
  state.transactionFails = false;
  state.identityDocs = [];
  state.uploadAudits = [];

  state.created = [];
  state.updates = [];
  installDatabase();
});

describe("submitIdentityVerification", () => {
  it("refuses an application that does not belong to the courier", async () => {
    state.db.courierApplication.findFirst = vi.fn(async () => null);

    const result = await submitIdentityVerification({
      courierId: COURIER_ID,
      applicationId: APPLICATION_ID,
      actorId: ACTOR_ID,
      files: completeFiles(),
    });

    expect(result).toEqual({ ok: false, error: "forbidden" });
    expect(state.db.courierApplication.findFirst).toHaveBeenCalledWith({
      where: { id: APPLICATION_ID, courierId: COURIER_ID },
      select: { id: true },
    });
    expect(state.stored).toEqual([]);
  });

  it("refuses a partial set before any byte reaches storage", async () => {
    const result = await submitIdentityVerification({
      courierId: COURIER_ID,
      applicationId: APPLICATION_ID,
      actorId: ACTOR_ID,
      files: [file("NATIONAL_ID_FRONT"), file("NATIONAL_ID_BACK")],
    });

    expect(result).toMatchObject({ ok: false, error: "identity_slots_required" });
    expect(state.stored).toEqual([]);
    expect(state.db.$transaction).not.toHaveBeenCalled();
  });

  it("binds every row and storage key to the application read from the database", async () => {
    const result = await submitIdentityVerification({
      courierId: COURIER_ID,
      applicationId: "00000000-0000-4000-8000-000000000000",
      actorId: ACTOR_ID,
      files: completeFiles(),
    });

    expect(result.ok).toBe(true);
    expect(state.stored).toHaveLength(3);
    for (const key of state.stored) {
      expect(key.startsWith(`courier-documents/${APPLICATION_ID}/`)).toBe(true);
    }
    const rows = state.created;
    expect(rows.map((row) => row.type)).toEqual([
      "NATIONAL_ID_FRONT",
      "NATIONAL_ID_BACK",
      "SELFIE",
    ]);
    expect(rows.every((row) => row.courierApplicationId === APPLICATION_ID)).toBe(true);
    expect(rows.every((row) => row.status === "PENDING")).toBe(true);
  });

  it("audits the submission under the owning application", async () => {
    await submitIdentityVerification({
      courierId: COURIER_ID,
      applicationId: APPLICATION_ID,
      actorId: ACTOR_ID,
      files: completeFiles(),
    });

    expect(state.audit).toHaveLength(1);
    expect(state.audit[0]).toMatchObject({
      actorId: ACTOR_ID,
      action: "COURIER_DOCUMENT_UPLOADED",
      targetType: "courier_application",
      targetId: APPLICATION_ID,
    });
    expect(state.audit[0].metadata.source).toBe("identity_verification");
  });

  it("rejects a capture larger than the shared identity cap", async () => {
    const result = await submitIdentityVerification({
      courierId: COURIER_ID,
      applicationId: APPLICATION_ID,
      actorId: ACTOR_ID,
      files: [{ ...file("SELFIE"), bytes: new Uint8Array(64).fill(0xff) }].concat([
        file("NATIONAL_ID_FRONT"),
        file("NATIONAL_ID_BACK"),
      ]),
      maxBytes: 16,
    });

    expect(result).toMatchObject({ ok: false, error: "file_too_large" });
    expect(state.stored).toEqual([]);
  });

  it("rejects a document type outside the identity slots", async () => {
    const result = await submitIdentityVerification({
      courierId: COURIER_ID,
      applicationId: APPLICATION_ID,
      actorId: ACTOR_ID,
      files: [file("NATIONAL_ID"), file("NATIONAL_ID_BACK"), file("SELFIE")],
    });

    expect(result).toMatchObject({ ok: false, error: "identity_slots_required" });
    expect(state.stored).toEqual([]);
  });

  it("deletes stored objects when the database write fails", async () => {
    state.transactionFails = true;

    await expect(
      submitIdentityVerification({
        courierId: COURIER_ID,
        applicationId: APPLICATION_ID,
        actorId: ACTOR_ID,
        files: completeFiles(),
      }),
    ).rejects.toThrow("db unavailable");

    expect(state.deleted).toEqual(state.stored);
  });
});

describe("identity replacement limit", () => {
  it("does not count the registration submission against the limit", async () => {
    givenSubmission(0);

    const result = await submit(2);

    expect(result.ok).toBe(true);
    expect(state.created).toHaveLength(3);
  });

  it("allows two replacements before any decision and refuses the third", async () => {
    givenSubmission(0, 1, new Date("2026-01-01T09:00:00.000Z"));
    givenSubmission(1, 2, new Date("2026-01-01T09:05:00.000Z"));
    givenSubmission(2, 3, new Date("2026-01-01T09:10:00.000Z"));

    const result = await submit(4);

    expect(result).toEqual({ ok: false, error: "identity_limit_reached" });
    expect(state.stored).toEqual([]);
    expect(state.created).toHaveLength(0);
  });

  it("counts every set after an administrator decision, with no free first set", async () => {
    // A courier verified the legacy way: one decided capture, no slot sets yet.
    state.identityDocs.push({
      id: "legacy",
      type: "NATIONAL_ID",
      contentHash: "l",
      reviewedAt: new Date("2026-01-01T08:00:00.000Z"),
    });
    givenSubmission(0, 1, new Date("2026-01-01T09:00:00.000Z"));
    givenSubmission(1, 2, new Date("2026-01-01T09:05:00.000Z"));

    const result = await submit(3);

    expect(result).toEqual({ ok: false, error: "identity_limit_reached" });
    expect(state.stored).toEqual([]);
  });

  it("refuses a third replacement after a decision and reopens at the next decision", async () => {
    givenSubmission(0, 1, new Date("2026-01-01T09:00:00.000Z"));
    givenSubmission(1, 2, new Date("2026-01-01T10:05:00.000Z"));
    givenSubmission(2, 3, new Date("2026-01-01T10:10:00.000Z"));
    givenDecision(new Date("2026-01-01T10:00:00.000Z"));

    expect(await submit(4)).toEqual({ ok: false, error: "identity_limit_reached" });

    // The administrator rules on the pending captures: a new cycle begins.
    givenDecision(new Date("2026-01-01T11:00:00.000Z"));

    expect((await submit(4)).ok).toBe(true);
  });

  it("recounts under the row lock so a racing request cannot take the last slot", async () => {
    givenSubmission(0, 1, new Date("2026-01-01T09:00:00.000Z"));
    givenSubmission(1, 2, new Date("2026-01-01T09:05:00.000Z"));
    const run = state.db.$transaction.getMockImplementation();
    state.db.$transaction = vi.fn(async (fn: any) => {
      // Another request committed a third submission between the unlocked
      // read (one replacement used, one free) and the lock.
      state.uploadAudits.push({
        createdAt: new Date("2026-01-01T09:06:00.000Z"),
        metadata: { source: "identity_verification", documentIds: ["race-0", "race-1", "race-2"] },
      });
      return run(fn);
    });

    const result = await submit(4);

    expect(result).toEqual({ ok: false, error: "identity_limit_reached" });
    expect(state.created).toHaveLength(0);
    expect(state.deleted).toEqual(state.stored);
    expect(state.deleted).toHaveLength(3);
  });

  it("takes the application row lock before reading the cycle", async () => {
    const calls: string[] = [];
    const run = state.db.$transaction.getMockImplementation();
    state.db.$transaction = vi.fn(async (fn: any) =>
      run(async (tx: any) => {
        tx.$queryRaw = vi.fn(async () => {
          calls.push("lock");
          return [];
        });
        const create = tx.courierDocument.create;
        tx.courierDocument.create = vi.fn(async (args: any) => {
          calls.push("create");
          return create(args);
        });
        return fn(tx);
      }),
    );

    await submit(1);

    expect(calls[0]).toBe("lock");
    expect(calls).toContain("create");
  });

  it("refuses an exact repeat of an earlier capture set", async () => {
    givenSubmission(0, 7);

    const result = await submit(7);

    expect(result).toEqual({ ok: false, error: "duplicate_submission" });
    expect(state.stored).toEqual([]);
    expect(state.created).toHaveLength(0);
  });

  it("accepts the same card sides with a retaken selfie", async () => {
    givenSubmission(0, 7);

    const result = await submitIdentityVerification({
      courierId: COURIER_ID,
      applicationId: APPLICATION_ID,
      actorId: ACTOR_ID,
      files: [file("NATIONAL_ID_FRONT", 7), file("NATIONAL_ID_BACK", 7), file("SELFIE", 8)],
    });

    expect(result.ok).toBe(true);
    expect(state.created).toHaveLength(3);
  });

  it("refuses a card format the slot does not allow", async () => {
    const result = await submitIdentityVerification({
      courierId: COURIER_ID,
      applicationId: APPLICATION_ID,
      actorId: ACTOR_ID,
      files: [
        file("NATIONAL_ID_FRONT"),
        file("NATIONAL_ID_BACK"),
        { ...file("SELFIE"), contentType: "application/pdf", filename: "selfie.pdf" },
      ],
    });

    expect(result).toEqual({ ok: false, error: "invalid_content_type", missing: [] });
    expect(state.stored).toEqual([]);
  });

  it("audits each accepted submission so the next cycle read can count it", async () => {
    await submit(1);

    expect(state.audit).toHaveLength(1);
    expect(state.audit[0].metadata).toMatchObject({
      source: "identity_verification",
      applicationId: APPLICATION_ID,
      documentIds: state.created.map((row) => row.id),
    });
  });
});

describe("reviewDocument", () => {
  it("requires a reason for a rejection", async () => {
    const result = await reviewDocument("doc-1", ACTOR_ID, "REJECTED");

    expect(result).toEqual({ ok: false, error: "reason_required" });
    expect(state.updates).toEqual([]);
  });

  it("treats a blank reason as missing for a resubmission request", async () => {
    const result = await reviewDocument("doc-1", ACTOR_ID, "RESUBMISSION_REQUIRED", "   ");

    expect(result).toEqual({ ok: false, error: "reason_required" });
    expect(state.updates).toEqual([]);
  });

  it("stores the trimmed reason and audits it", async () => {
    const result = await reviewDocument(
      "doc-1",
      ACTOR_ID,
      "REJECTED",
      "  Card corners are cut off  ",
    );

    expect(result.ok).toBe(true);
    expect(state.updates[0]).toMatchObject({
      status: "REJECTED",
      reviewNote: "Card corners are cut off",
    });
    expect(state.audit[0].metadata.note).toBe("Card corners are cut off");
  });

  it("still allows an approval without a note", async () => {
    const result = await reviewDocument("doc-1", ACTOR_ID, "APPROVED");

    expect(result.ok).toBe(true);
    expect(state.updates[0]).toMatchObject({ status: "APPROVED", reviewNote: null });
  });
});
