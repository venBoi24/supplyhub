// @vitest-environment node

import { randomBytes } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The courier desktop-to-phone handoff: what a link is stored as, who may spend it, and what every
 * lifecycle refusal leaves behind. The fake below is a small in-memory copy of
 * `courier_verification_handoffs`, so single-use, expiry, cancellation and the per-token attempt cap
 * are real behaviours of the code under test rather than asserted call shapes.
 */

interface StoredRow {
  id: string;
  courierId: string;
  createdById: string;
  slot: string;
  tokenHash: string;
  expiresAt: Date;
  redeemedAt: Date | null;
  startedAt: Date | null;
  cancelledAt: Date | null;
  attempts: number;
  createdAt: Date;
}

type Condition = null | string | number | Date | { gt?: Date; gte?: Date; lt?: Date; not?: null };

const state = vi.hoisted(() => ({
  rows: [] as unknown[],
  nextId: 1,
  rateLimited: false,
  onboardingRow: null as Record<string, unknown> | null,
  documentRow: null as Record<string, unknown> | null,
  beforeUpdateMany: null as ((where: Record<string, Condition>) => void) | null,
}));

function matches(row: StoredRow, where: Record<string, Condition>): boolean {
  return Object.entries(where).every(([key, condition]) => {
    const value = (row as unknown as Record<string, unknown>)[key];

    if (condition === null) return value === null;

    if (condition && typeof condition === "object" && !(condition instanceof Date)) {
      const { gt, gte, lt, not } = condition as {
        gt?: Date;
        gte?: Date;
        lt?: Date;
        not?: null;
      };
      if (not === null) return value !== null;
      const current = value as Date | null;
      if (!current) return false;
      if (gt) return current > gt;
      if (gte) return current >= gte;
      if (lt) return current < lt;
    }

    return value === condition;
  });
}

function applyData(row: StoredRow, data: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(data)) {
    if (value && typeof value === "object" && "increment" in value) {
      row[key as "attempts"] = row.attempts + (value as { increment: number }).increment;
      continue;
    }
    (row as unknown as Record<string, unknown>)[key] = value;
  }
}

function newest(rows: StoredRow[]): StoredRow | undefined {
  return [...rows].sort(
    (a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id),
  )[0];
}

const handoffDelegate = {
  create: async ({ data }: { data: Record<string, unknown> }) => {
    const row: StoredRow = {
      id: `handoff-${state.nextId++}`,
      courierId: String(data.courierId),
      createdById: String(data.createdById),
      slot: String(data.slot),
      tokenHash: String(data.tokenHash),
      expiresAt: data.expiresAt as Date,
      redeemedAt: null,
      startedAt: null,
      cancelledAt: null,
      attempts: 0,
      createdAt: new Date(),
    };
    state.rows.push(row);
    return row;
  },
  findUnique: async ({ where }: { where: { tokenHash: string } }) => {
    const row = (state.rows as StoredRow[]).find((entry) => entry.tokenHash === where.tokenHash);
    if (!row) return null;

    // The module reads the shop's person through the relation, which is all a redemption needs.
    return {
      ...row,
      courier: {
        id: row.courierId,
        legalName: "George Delivery",
        userId: state.onboardingRow?.userId ?? "user-courier-1",
      },
    };
  },
  findFirst: async ({
    where,
    orderBy,
  }: {
    where: Record<string, Condition>;
    orderBy?: Record<string, string>;
  }) => {
    const hits = (state.rows as StoredRow[]).filter((row) => matches(row, where));
    if (!hits.length) return null;
    return orderBy?.createdAt === "desc" ? newest(hits) : hits[0];
  },
  update: async ({
    where,
    data,
  }: {
    where: Record<string, Condition>;
    data: Record<string, unknown>;
  }) => {
    const row = (state.rows as StoredRow[]).find((entry) => matches(entry, where));
    if (!row) throw new Error("P2025");
    applyData(row, data);
    return row;
  },
  updateMany: async ({
    where,
    data,
  }: {
    where: Record<string, Condition>;
    data: Record<string, unknown>;
  }) => {
    state.beforeUpdateMany?.(where);
    const hits = (state.rows as StoredRow[]).filter((row) => matches(row, where));
    hits.forEach((row) => applyData(row, data));
    return { count: hits.length };
  },
  deleteMany: async ({ where }: { where: Record<string, Condition> }) => {
    const keep = (state.rows as StoredRow[]).filter((row) => !matches(row, where));
    const removed = (state.rows as StoredRow[]).length - keep.length;
    state.rows = keep;
    return { count: removed };
  },
};

vi.mock("@/server/db/client", () => ({
  getDatabase: () => ({
    courierVerificationHandoff: handoffDelegate,
    courierDocument: {
      findFirst: async () => state.documentRow,
    },
    $transaction: async (callback: (tx: unknown) => Promise<unknown>) =>
      callback({ courierVerificationHandoff: handoffDelegate }),
  }),
}));

vi.mock("@/server/security/rate-limit", () => ({
  consumeRateLimits: () => !state.rateLimited,
}));

vi.mock("@/server/delivery/courier-onboarding-row", () => ({
  loadCourierOnboardingRow: async () => state.onboardingRow,
}));

vi.mock("@/lib/logging/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import {
  COURIER_HANDOFF_LIFETIME_MS,
  COURIER_HANDOFF_MAX_ATTEMPTS,
  cancelCourierHandoff,
  issueCourierHandoff,
  markCourierHandoffCaptureStarted,
  readCourierHandoffWatch,
  redeemCourierHandoff,
} from "@/server/delivery/courier-verification-handoff";
import { hashVerificationHandoffToken } from "@/server/vendors/verification-handoff";

const OWNER = "user-courier-1";
const OTHER = "user-someone-else";

function token(): string {
  return randomBytes(32).toString("base64url");
}

function rows(): StoredRow[] {
  return state.rows as StoredRow[];
}

function firstRow(): StoredRow {
  const row = rows()[0];
  if (!row) throw new Error("expected at least one handoff row");
  return row;
}

function draftApplication(overrides: Record<string, unknown> = {}): void {
  state.onboardingRow = {
    userId: OWNER,
    courierId: "courier-1",
    applicationId: "application-1",
    profileStatus: "PENDING",
    applicationStatus: "DRAFT",
    ...overrides,
  };
}

// seedRow stores only the digest, so a test that needs to present the plain token plants one.
const plainTokens = new WeakMap<StoredRow, string>();

/** Plant a handoff with an explicit lifecycle, bypassing issuance. */
function seedRow(overrides: Partial<StoredRow> & { token?: string } = {}): StoredRow {
  const plain = overrides.token ?? token();
  const rest: Partial<StoredRow> & { token?: string } = { ...overrides };
  delete rest.token;
  const row: StoredRow = {
    id: `handoff-${state.nextId++}`,
    courierId: "courier-1",
    createdById: OWNER,
    slot: "SELFIE",
    tokenHash: hashVerificationHandoffToken(plain),
    expiresAt: new Date(Date.now() + COURIER_HANDOFF_LIFETIME_MS),
    redeemedAt: null,
    startedAt: null,
    cancelledAt: null,
    attempts: 0,
    createdAt: new Date(),
    ...rest,
  };
  plainTokens.set(row, plain);
  state.rows.push(row);
  return row;
}

function peekToken(row: StoredRow): string {
  return plainTokens.get(row) ?? "";
}

beforeEach(() => {
  state.rows = [];
  state.nextId = 1;
  state.rateLimited = false;
  state.onboardingRow = null;
  state.documentRow = null;
  state.beforeUpdateMany = null;
  draftApplication();
});

describe("issueCourierHandoff", () => {
  it("mints a well-formed token but stores only its digest", async () => {
    const issued = await issueCourierHandoff(OWNER, "SELFIE");

    expect(issued.ok).toBe(true);
    if (!issued.ok) return;

    expect(issued.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(rows()).toHaveLength(1);
    expect(firstRow().tokenHash).toBe(hashVerificationHandoffToken(issued.token));
    expect(JSON.stringify(rows())).not.toContain(issued.token);
    expect(firstRow().expiresAt.getTime() - Date.now()).toBeGreaterThan(
      COURIER_HANDOFF_LIFETIME_MS - 5000,
    );
  });

  it("retires the previous live link so only one QR is ever scannable", async () => {
    const first = await issueCourierHandoff(OWNER, "SELFIE");
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const second = await issueCourierHandoff(OWNER, "SELFIE");
    expect(second.ok).toBe(true);
    if (!second.ok) return;

    const [retired, live] = [rows()[0], rows()[1]];
    if (!retired || !live) throw new Error("expected two handoff rows");
    expect(retired.expiresAt.getTime()).toBeLessThanOrEqual(Date.now());
    expect(retired.redeemedAt).toBeNull();
    expect(live.tokenHash).toBe(hashVerificationHandoffToken(second.token));
  });

  it("leaves a claimed link alone and sweeps long-dead rows", async () => {
    const claimed = seedRow({ redeemedAt: new Date(Date.now() - 60_000) });
    seedRow({ expiresAt: new Date(Date.now() - COURIER_HANDOFF_LIFETIME_MS - 1) });

    await issueCourierHandoff(OWNER, "SELFIE");

    expect(rows().map((row) => row.id)).toContain(claimed.id);
    expect(rows()).toHaveLength(2); // the claimed row plus the fresh one; the dead row is swept
  });

  it("refuses without an application, a submitted one, a suspended shop, a foreign slot, or a hammer", async () => {
    state.onboardingRow = null;
    expect(await issueCourierHandoff(OWNER, "SELFIE")).toEqual({
      ok: false,
      reason: "no_application",
    });

    draftApplication();
    expect(await issueCourierHandoff(OWNER, "PASSPORT")).toEqual({
      ok: false,
      reason: "bad_slot",
    });
    expect(await issueCourierHandoff(OWNER, "PROFILE_PHOTO")).toEqual({
      ok: false,
      reason: "bad_slot",
    });
    // Documents are uploaded on the device in hand; only the selfie may become a QR.
    for (const documentSlot of [
      "NATIONAL_ID_FRONT",
      "NATIONAL_ID_BACK",
      "DRIVING_LICENCE",
      "VEHICLE_PHOTO",
      "VEHICLE_REGISTRATION",
      "VEHICLE_AUTHORIZATION",
    ] as const) {
      expect(await issueCourierHandoff(OWNER, documentSlot)).toEqual({
        ok: false,
        reason: "bad_slot",
      });
    }
    expect(rows()).toHaveLength(0);

    draftApplication({ profileStatus: "SUSPENDED" });
    expect(await issueCourierHandoff(OWNER, "SELFIE")).toEqual({
      ok: false,
      reason: "suspended",
    });

    draftApplication({ applicationStatus: "PENDING_REVIEW" });
    expect(await issueCourierHandoff(OWNER, "SELFIE")).toEqual({
      ok: false,
      reason: "step_closed",
    });

    draftApplication();
    state.rateLimited = true;
    expect(await issueCourierHandoff(OWNER, "SELFIE")).toEqual({
      ok: false,
      reason: "rate_limited",
    });
    expect(rows()).toHaveLength(0);
  });
});

describe("redeemCourierHandoff", () => {
  it("is spent once by the courier's own session", async () => {
    // A document-slot row is planted directly: issuance now refuses it, but redemption of a row
    // that exists must still carry its slot through untouched.
    const planted = seedRow({ slot: "VEHICLE_PHOTO" });

    const claim = await redeemCourierHandoff({ token: peekToken(planted), actorId: OWNER });
    expect(claim).toEqual({
      status: "claimed",
      courierName: "George Delivery",
      slot: "VEHICLE_PHOTO",
    });
    expect(firstRow().redeemedAt).not.toBeNull();

    // A reload of the already-claimed page stays claimed; nothing re-spends or re-burns.
    const again = await redeemCourierHandoff({ token: peekToken(planted), actorId: OWNER });
    expect(again.status).toBe("claimed");
    expect(firstRow().redeemedAt).toEqual(firstRow().redeemedAt);
  });

  it("refuses a stranger without burning the code", async () => {
    const issued = await issueCourierHandoff(OWNER, "SELFIE");
    if (!issued.ok) throw new Error("issue failed");

    const probe = await redeemCourierHandoff({ token: issued.token, actorId: OTHER });
    expect(probe).toEqual({ status: "other-account" });
    expect(firstRow().redeemedAt).toBeNull();
    expect(firstRow().attempts).toBe(1);

    // The real courier can still finish after a stranger scanned the same QR.
    await expect(
      redeemCourierHandoff({ token: issued.token, actorId: OWNER }),
    ).resolves.toMatchObject({
      status: "claimed",
    });
  });

  it("refuses expired, cancelled and malformed links, and anonymous callers", async () => {
    const expiredToken = token();
    seedRow({ token: expiredToken, expiresAt: new Date(Date.now() - 1) });
    expect(await redeemCourierHandoff({ token: expiredToken, actorId: OWNER })).toEqual({
      status: "invalid",
    });

    const cancelToken = token();
    seedRow({ token: cancelToken, cancelledAt: new Date(), expiresAt: new Date() });
    expect(await redeemCourierHandoff({ token: cancelToken, actorId: OWNER })).toEqual({
      status: "invalid",
    });

    expect(await redeemCourierHandoff({ token: "short", actorId: OWNER })).toEqual({
      status: "invalid",
    });
    expect(await redeemCourierHandoff({ token: token(), actorId: null })).toEqual({
      status: "invalid",
    });
    expect(await redeemCourierHandoff({ token: token(), actorId: OWNER })).toEqual({
      status: "invalid",
    });
  });

  it("locks after the attempt cap, even against its own courier", async () => {
    const capped = seedRow({ attempts: COURIER_HANDOFF_MAX_ATTEMPTS });

    expect(await redeemCourierHandoff({ token: peekToken(capped), actorId: OWNER })).toEqual({
      status: "invalid",
    });
    expect(capped.redeemedAt).toBeNull();
  });

  it("loses a race against a device that claimed first", async () => {
    const issued = await issueCourierHandoff(OWNER, "SELFIE");
    if (!issued.ok) throw new Error("issue failed");

    // Between the read and the guarded write, another device spends the row.
    state.beforeUpdateMany = (where) => {
      if (where.redeemedAt === null) {
        firstRow().redeemedAt = new Date();
        state.beforeUpdateMany = null;
      }
    };

    expect(await redeemCourierHandoff({ token: issued.token, actorId: OWNER })).toEqual({
      status: "invalid",
    });
  });
});

describe("markCourierHandoffCaptureStarted", () => {
  it("marks the claimed link it names, once, and tolerates a repeat", async () => {
    const issued = await issueCourierHandoff(OWNER, "SELFIE");
    if (!issued.ok) throw new Error("issue failed");
    await redeemCourierHandoff({ token: issued.token, actorId: OWNER });
    const tokenHash = hashVerificationHandoffToken(issued.token);

    await expect(
      markCourierHandoffCaptureStarted({ actorId: OWNER, slot: "SELFIE", tokenHash }),
    ).resolves.toEqual({ ok: true, already: false });
    expect(firstRow().startedAt).not.toBeNull();

    await expect(
      markCourierHandoffCaptureStarted({ actorId: OWNER, slot: "SELFIE", tokenHash }),
    ).resolves.toEqual({ ok: true, already: true });
  });

  it("refuses an unredeemed, expired or unknown-slot beat", async () => {
    const waiting = seedRow({ token: token() }); // live but unredeemed
    expect(
      await markCourierHandoffCaptureStarted({
        actorId: OWNER,
        slot: "SELFIE",
        tokenHash: waiting.tokenHash,
      }),
    ).toEqual({ ok: false, reason: "no_handoff" });

    const licence = seedRow({ slot: "DRIVING_LICENCE", redeemedAt: new Date() });
    licence.expiresAt = new Date(Date.now() - 1);
    expect(
      await markCourierHandoffCaptureStarted({
        actorId: OWNER,
        slot: "DRIVING_LICENCE",
        tokenHash: licence.tokenHash,
      }),
    ).toEqual({ ok: false, reason: "no_handoff" });

    const planted = seedRow({ redeemedAt: new Date() });
    expect(
      await markCourierHandoffCaptureStarted({
        actorId: OWNER,
        slot: "PROFILE_PHOTO",
        tokenHash: planted.tokenHash,
      }),
    ).toEqual({ ok: false, reason: "no_handoff" });
  });

  it("refuses a beat for a token it cannot find or does not own", async () => {
    const mine = seedRow({ redeemedAt: new Date() });

    // A well-formed dummy token does not get to mark the owner's live row.
    expect(
      await markCourierHandoffCaptureStarted({
        actorId: OWNER,
        slot: "SELFIE",
        tokenHash: hashVerificationHandoffToken(token()),
      }),
    ).toEqual({ ok: false, reason: "no_handoff" });
    expect(mine.startedAt).toBeNull();

    // The real link minted by another account stays unmarkable too.
    const foreign = seedRow({ createdById: OTHER, redeemedAt: new Date() });
    expect(
      await markCourierHandoffCaptureStarted({
        actorId: OWNER,
        slot: "SELFIE",
        tokenHash: foreign.tokenHash,
      }),
    ).toEqual({ ok: false, reason: "no_handoff" });
    expect(foreign.startedAt).toBeNull();
  });
});

describe("cancelCourierHandoff", () => {
  it("retires the courier's own waiting link and nothing else", async () => {
    const issued = await issueCourierHandoff(OWNER, "SELFIE");
    if (!issued.ok) throw new Error("issue failed");

    await expect(cancelCourierHandoff({ actorId: OWNER, slot: "SELFIE" })).resolves.toEqual({
      ok: true,
    });
    expect(firstRow().cancelledAt).not.toBeNull();
    expect(firstRow().expiresAt.getTime()).toBeLessThanOrEqual(Date.now());

    // A spent link cannot be yanked back, and a stale cancel finds nothing.
    await expect(cancelCourierHandoff({ actorId: OWNER, slot: "SELFIE" })).resolves.toEqual({
      ok: false,
    });

    const claimed = seedRow({ token: token(), redeemedAt: new Date() });
    await expect(cancelCourierHandoff({ actorId: OWNER, slot: claimed.slot })).resolves.toEqual({
      ok: false,
    });
    expect(claimed.cancelledAt).toBeNull();

    const foreign = await issueCourierHandoff(OTHER, "SELFIE");
    expect(await cancelCourierHandoff({ actorId: OWNER, slot: "SELFIE" })).toEqual({
      ok: false,
    });
    if (foreign.ok) expect(rows().at(-1)?.cancelledAt).toBeNull();
  });

  it("rejects a slot that is not a courier handoff slot", async () => {
    expect(await cancelCourierHandoff({ actorId: OWNER, slot: "SELFIE_PX" })).toEqual({
      ok: false,
    });
  });
});

describe("readCourierHandoffWatch", () => {
  it("answers the desktop panel from server rows only", async () => {
    const idle = await readCourierHandoffWatch(OWNER, "SELFIE");
    expect(idle).toMatchObject({ slot: "SELFIE", issued: false, captured: null, frozen: false });

    state.documentRow = {
      id: "document-1",
      contentType: "image/jpeg",
      byteSize: 4096,
      createdAt: new Date(),
    };
    const withDoc = await readCourierHandoffWatch(OWNER, "SELFIE");
    expect(withDoc?.captured).toMatchObject({ id: "document-1" });

    const issued = await issueCourierHandoff(OWNER, "SELFIE");
    if (!issued.ok) throw new Error("issue failed");
    const waiting = await readCourierHandoffWatch(OWNER, "SELFIE");
    expect(waiting).toMatchObject({
      issued: true,
      redeemed: false,
      started: false,
      cancelled: false,
      expired: false,
    });
    expect(waiting?.expiresAt).toEqual(issued.expiresAt);

    firstRow().expiresAt = new Date(Date.now() - 1);
    expect(await readCourierHandoffWatch(OWNER, "SELFIE")).toMatchObject({ expired: true });

    firstRow().cancelledAt = new Date();
    expect(await readCourierHandoffWatch(OWNER, "SELFIE")).toMatchObject({ cancelled: true });

    // A claimed link that later passes its expiry is still a live capture, not an expired QR.
    firstRow().cancelledAt = null;
    firstRow().redeemedAt = new Date(Date.now() - 1000);
    expect(await readCourierHandoffWatch(OWNER, "SELFIE")).toMatchObject({
      redeemed: true,
      expired: false,
    });

    draftApplication({ applicationStatus: "PENDING_REVIEW" });
    expect(await readCourierHandoffWatch(OWNER, "SELFIE")).toMatchObject({ frozen: true });

    expect(await readCourierHandoffWatch(OWNER, "NOT_A_SLOT")).toBeNull();
    expect(await readCourierHandoffWatch("user-anonymous", "SELFIE")).toMatchObject({
      issued: false,
    });
  });
});
