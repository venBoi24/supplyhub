// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The desktop-to-phone handoff link: what it may be minted for, what it refuses, and what a spend
 * leaves behind.
 *
 * The module is deliberately boring to test because it is the one place in onboarding where a token
 * stands in for a person. These tests hold a small in-memory copy of `vendor_verification_handoffs`
 * so the interesting properties are real rather than asserted about call shapes: a link is only
 * ever stored as a digest, only its shop's owner can spend it, one QR cannot be claimed twice, and
 * a wrong phone is refused without the link being burned.
 */

interface StoredRow {
  id: string;
  vendorId: string;
  createdById: string;
  tokenHash: string;
  expiresAt: Date;
  redeemedAt: Date | null;
  attempts: number;
  createdAt: Date;
}

const state = vi.hoisted(() => ({
  rows: [] as unknown[],
  nextId: 1,
  vendorRow: null as Record<string, unknown> | null,
  stepGate: null as string | null,
  rateLimited: false,
  findUniqueCalls: 0,
}));

function matches(row: StoredRow, where: Record<string, unknown>): boolean {
  return Object.entries(where).every(([key, condition]) => {
    const value = (row as unknown as Record<string, unknown>)[key];

    if (condition === null) return value === null;

    if (condition && typeof condition === "object" && !Array.isArray(condition)) {
      const { gt, lt } = condition as { gt?: Date; lt?: Date };
      const current = value as Date | null;
      if (!current) return false;
      if (gt) return current > gt;
      if (lt) return current < lt;
    }

    return value === condition;
  });
}

function applyData(row: StoredRow, data: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(data)) {
    if (value && typeof value === "object" && "increment" in value) {
      const increment = (value as { increment: number }).increment;
      (row as unknown as Record<string, unknown>)[key] =
        ((row as unknown as Record<string, number>)[key] ?? 0) + increment;
      continue;
    }

    (row as unknown as Record<string, unknown>)[key] = value;
  }
}

const delegate = {
  create: async ({ data }: { data: Record<string, unknown> }) => {
    const row: StoredRow = {
      id: `handoff-${state.nextId++}`,
      vendorId: String(data.vendorId),
      createdById: String(data.createdById),
      tokenHash: String(data.tokenHash),
      expiresAt: data.expiresAt as Date,
      redeemedAt: (data.redeemedAt as Date | undefined) ?? null,
      attempts: 0,
      createdAt: new Date(),
    };
    state.rows.push(row);
    return row;
  },
  findUnique: async ({ where }: { where: { tokenHash: string } }) => {
    state.findUniqueCalls += 1;
    const row = state.rows.find((entry) => (entry as StoredRow).tokenHash === where.tokenHash);
    if (!row) return null;

    const stored = row as StoredRow;

    // The module reads the shop through the relation, which is all it needs to bind a link.
    return {
      ...stored,
      vendor: {
        id: stored.vendorId,
        name: "Venture Boy",
        ownerId: (state.vendorRow as { ownerId?: string } | null)?.ownerId ?? "vendor-owner",
      },
    };
  },
  update: async ({
    where,
    data,
  }: {
    where: Record<string, unknown>;
    data: Record<string, unknown>;
  }) => {
    const row = state.rows.find((entry) => matches(entry as StoredRow, where)) as
      StoredRow | undefined;
    if (!row) throw new Error("P2025");
    applyData(row, data);
    return row;
  },
  updateMany: async ({
    where,
    data,
  }: {
    where: Record<string, unknown>;
    data: Record<string, unknown>;
  }) => {
    const hits = state.rows.filter((entry) => matches(entry as StoredRow, where)) as StoredRow[];
    hits.forEach((row) => applyData(row, data));
    return { count: hits.length };
  },
  deleteMany: async ({ where }: { where: Record<string, unknown> }) => {
    const keep: unknown[] = [];
    let removed = 0;

    for (const entry of state.rows) {
      if (matches(entry as StoredRow, where)) removed += 1;
      else keep.push(entry);
    }

    state.rows = keep;
    return { count: removed };
  },
};

vi.mock("@/server/db/client", () => ({
  getDatabase: () => ({
    vendorVerificationHandoff: delegate,
    $transaction: async (callback: (tx: unknown) => Promise<unknown>) =>
      callback({ vendorVerificationHandoff: delegate }),
  }),
}));

vi.mock("@/server/security/rate-limit", () => ({
  consumeRateLimits: () => !state.rateLimited,
}));

vi.mock("@/server/vendors/onboarding-row", () => ({
  loadOnboardingRow: async () => state.vendorRow,
  stepGateFailure: () => state.stepGate,
}));

vi.mock("@/lib/logging/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import {
  VERIFICATION_HANDOFF_LIFETIME_MS,
  VERIFICATION_HANDOFF_MAX_ATTEMPTS,
  hashVerificationHandoffToken,
  issueVerificationHandoff,
  redeemVerificationHandoff,
} from "@/server/vendors/verification-handoff";

const OWNER = "user-seller-1";
const OTHER = "user-someone-else";

function openApplication(): Record<string, unknown> {
  const row: Record<string, unknown> = {
    id: "vendor-1",
    ownerId: OWNER,
    name: "Venture Boy",
    slug: "venture-boy",
    companyName: "Venture Boy Ltd",
    status: "ONBOARDING",
    verificationStatus: "NOT_SUBMITTED",
    companyCompletedAt: new Date("2026-12-01T08:00:00.000Z"),
    shopCompletedAt: new Date("2026-12-01T09:00:00.000Z"),
    verificationSubmittedAt: null,
  };
  state.vendorRow = row;
  return row;
}

function rows(): StoredRow[] {
  return state.rows as StoredRow[];
}

beforeEach(() => {
  state.rows = [];
  state.nextId = 1;
  state.vendorRow = null;
  state.stepGate = null;
  state.rateLimited = false;
  state.findUniqueCalls = 0;
  openApplication();
});

describe("issueVerificationHandoff", () => {
  it("mints an unguessable link and stores only its digest", async () => {
    const issued = await issueVerificationHandoff(OWNER);

    if (!issued.ok) throw new Error(`expected a minted link, got ${issued.reason}`);

    // 32 random bytes, base64url: 43 characters, and nothing in it derived from the seller or time.
    expect(issued.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(issued.token).not.toContain(OWNER);
    const lifetime = issued.expiresAt.getTime() - Date.now();
    expect(lifetime).toBeLessThanOrEqual(VERIFICATION_HANDOFF_LIFETIME_MS);
    expect(lifetime).toBeGreaterThan(VERIFICATION_HANDOFF_LIFETIME_MS - 5_000);

    expect(rows()).toHaveLength(1);
    expect(rows()[0]!.tokenHash).toBe(hashVerificationHandoffToken(issued.token));
    expect(rows()[0]!.tokenHash).toHaveLength(64);
    expect(rows()[0]!.tokenHash).not.toContain(issued.token);
    expect(rows()[0]).toMatchObject({ vendorId: "vendor-1", createdById: OWNER, redeemedAt: null });
  });

  it("never shows two live links for one shop", async () => {
    const first = await issueVerificationHandoff(OWNER);
    const second = await issueVerificationHandoff(OWNER);

    if (!first.ok || !second.ok) throw new Error("expected two mints");

    const retired = rows().find(
      (row) => row.tokenHash === hashVerificationHandoffToken(first.token),
    );
    const live = rows().find((row) => row.tokenHash === hashVerificationHandoffToken(second.token));

    expect(retired!.expiresAt <= new Date()).toBe(true);
    expect(live!.expiresAt > new Date()).toBe(true);
  });

  it("clears links that expired a whole lifetime ago in the same transaction", async () => {
    await issueVerificationHandoff(OWNER);
    const stale = rows()[0]!;
    stale.expiresAt = new Date(Date.now() - VERIFICATION_HANDOFF_LIFETIME_MS - 60_000);

    await issueVerificationHandoff(OWNER);

    expect(rows().some((row) => row.id === stale.id)).toBe(false);
  });

  it("refuses a shop that has not applied, is mid-onboarding, or is already approved", async () => {
    state.vendorRow = null;
    await expect(issueVerificationHandoff(OWNER)).resolves.toMatchObject({
      ok: false,
      reason: "no_application",
    });

    const reopened = openApplication();
    state.stepGate = "Finish the shop details first.";
    await expect(issueVerificationHandoff(OWNER)).resolves.toMatchObject({
      ok: false,
      reason: "step_closed",
    });

    state.stepGate = null;
    reopened.verificationStatus = "APPROVED";
    await expect(issueVerificationHandoff(OWNER)).resolves.toMatchObject({
      ok: false,
      reason: "already_reviewed",
    });
  });

  it("refuses a scripted caller without writing a link", async () => {
    state.rateLimited = true;

    await expect(issueVerificationHandoff(OWNER)).resolves.toMatchObject({
      ok: false,
      reason: "rate_limited",
    });
    expect(rows()).toHaveLength(0);
  });
});

describe("redeemVerificationHandoff", () => {
  async function mint(): Promise<string> {
    const issued = await issueVerificationHandoff(OWNER);
    if (!issued.ok) throw new Error("expected a minted link");
    return issued.token;
  }

  it("gives the shop's own seller the claim and spends the link", async () => {
    const token = await mint();

    await expect(redeemVerificationHandoff({ token, actorId: OWNER })).resolves.toEqual({
      status: "claimed",
      vendorName: "Venture Boy",
    });
    expect(rows()[0]!.redeemedAt).toBeInstanceOf(Date);
  });

  it("lets a seller who rescans their own spent link finish, instead of minting a replacement", async () => {
    const token = await mint();

    await redeemVerificationHandoff({ token, actorId: OWNER });
    await expect(redeemVerificationHandoff({ token, actorId: OWNER })).resolves.toMatchObject({
      status: "claimed",
    });
  });

  it("cannot be claimed twice, even by two tabs reading one QR", async () => {
    const token = await mint();

    const outcomes = await Promise.all([
      redeemVerificationHandoff({ token, actorId: OWNER }),
      redeemVerificationHandoff({ token, actorId: OWNER }),
    ]);

    expect(outcomes.filter((outcome) => outcome.status === "claimed")).toHaveLength(1);
  });

  it("refuses a stranger's phone and counts the attempt without spending the link", async () => {
    const token = await mint();

    await expect(redeemVerificationHandoff({ token, actorId: OTHER })).resolves.toEqual({
      status: "other-account",
    });
    expect(rows()[0]).toMatchObject({ attempts: 1, redeemedAt: null });
  });

  it("stops answering a link that has been offered to the wrong account too often", async () => {
    const token = await mint();

    for (let attempt = 0; attempt < VERIFICATION_HANDOFF_MAX_ATTEMPTS; attempt += 1) {
      await redeemVerificationHandoff({ token, actorId: OTHER });
    }

    expect(rows()[0]!.attempts).toBe(VERIFICATION_HANDOFF_MAX_ATTEMPTS);

    // The rightful owner is now refused too: a link that leaked to a stranger is retired, not
    // negotiated with. Minting a fresh one is the honest path.
    await expect(redeemVerificationHandoff({ token, actorId: OWNER })).resolves.toEqual({
      status: "invalid",
    });
    expect(rows()[0]!.redeemedAt).toBeNull();
  });

  it("treats an expired link as unusable and leaves it unspent", async () => {
    const token = await mint();
    rows()[0]!.expiresAt = new Date(Date.now() - 1_000);

    await expect(redeemVerificationHandoff({ token, actorId: OWNER })).resolves.toEqual({
      status: "invalid",
    });
    expect(rows()[0]!.redeemedAt).toBeNull();
  });

  it("says nothing about a token it does not recognise", async () => {
    await expect(
      redeemVerificationHandoff({ token: hashVerificationHandoffToken("unknown"), actorId: OWNER }),
    ).resolves.toEqual({ status: "invalid" });
  });

  it("does not query the table at all for a token that is not even the right shape", async () => {
    for (const junk of ["", "short", "a".repeat(64), `${"a".repeat(43)}#fragment`]) {
      await expect(redeemVerificationHandoff({ token: junk, actorId: OWNER })).resolves.toEqual({
        status: "invalid",
      });
    }

    expect(state.findUniqueCalls).toBe(0);
  });

  it("refuses a hammered link before reading its shop", async () => {
    const token = await mint();
    state.rateLimited = true;

    await expect(redeemVerificationHandoff({ token, actorId: OWNER })).resolves.toEqual({
      status: "invalid",
    });
    expect(rows()[0]).toMatchObject({ attempts: 0, redeemedAt: null });
  });
});
