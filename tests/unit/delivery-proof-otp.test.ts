// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- Fake Prisma facade for OTP unit tests; no database is contacted. */

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ db: {} as any }));

vi.mock("@/server/db/client", () => ({ getDatabase: () => state.db }));

import { generateOtp, verifyOtp } from "@/server/delivery/proofs";

interface FakeProof {
  id: string;
  otpHash: string | null;
  otpExpiresAt: Date | null;
  otpVerifiedAt: Date | null;
  otpAttempts: number;
}

let fake: {
  recentCount: number;
  created: Record<string, unknown> | null;
  proof: FakeProof | null;
  updates: Array<Record<string, unknown>>;
  updateManyCount: number | null;
  audit: unknown[];
};

function makeDb() {
  const db: any = {
    deliveryProof: {
      count: async () => fake.recentCount,
      create: async (args: any) => {
        fake.created = args.data;
        return { id: "proof-1", ...args.data };
      },
      findUnique: async () => fake.proof,
      findFirst: async () => fake.proof,
      update: async (args: any) => {
        fake.updates.push(args.data);
        if (fake.proof && args.data?.otpAttempts?.increment) {
          fake.proof.otpAttempts += args.data.otpAttempts.increment;
        }
        return fake.proof;
      },
      updateMany: async () => {
        if (fake.updateManyCount !== null) return { count: fake.updateManyCount };
        if (fake.proof && fake.proof.otpVerifiedAt === null) {
          fake.proof.otpVerifiedAt = new Date();
          return { count: 1 };
        }
        return { count: 0 };
      },
    },
    auditLog: { create: async (args: any) => fake.audit.push(args.data) },
    $transaction: async (callback: any) => callback(db),
  };
  return db;
}

beforeEach(() => {
  fake = {
    recentCount: 0,
    created: null,
    proof: null,
    updates: [],
    updateManyCount: null,
    audit: [],
  };
  state.db = makeDb();
});

describe("delivery OTP generation", () => {
  it("rate-limits after five generations in an hour", async () => {
    fake.recentCount = 5;
    const result = await generateOtp("shipment-1", "user-1");
    expect(result).toEqual({ ok: false, error: "rate_limited" });
    expect(fake.created).toBeNull();
  });

  it("generates a six-digit code and stores only a salted hash", async () => {
    const result = await generateOtp("shipment-1", "user-1");
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.otp).toMatch(/^\d{6}$/);
    const stored = fake.created as {
      otpHash: string;
      otpExpiresAt: Date;
      otpAttempts: number;
      attempt: number;
    };
    expect(stored.otpHash).not.toContain(result.otp);
    expect(stored.otpHash).toMatch(/^[a-f0-9]{32}:[a-f0-9]{64}$/);
    expect(stored.otpAttempts).toBe(0);
    expect(stored.attempt).toBe(1);
    const ttlMinutes = (stored.otpExpiresAt.getTime() - Date.now()) / 60_000;
    expect(ttlMinutes).toBeGreaterThan(9);
    expect(ttlMinutes).toBeLessThanOrEqual(10);
    expect(fake.audit).toHaveLength(1);
  });
});

describe("delivery OTP verification", () => {
  it("verifies the correct code exactly once", async () => {
    const generated = await generateOtp("shipment-1", "user-1");
    expect(generated.ok).toBe(true);
    if (!generated.ok) return;

    fake.proof = {
      id: generated.proofId,
      otpHash: (fake.created as { otpHash: string }).otpHash,
      otpExpiresAt: (fake.created as { otpExpiresAt: Date }).otpExpiresAt,
      otpVerifiedAt: null,
      otpAttempts: 0,
    };

    expect(await verifyOtp(generated.proofId, generated.otp)).toEqual({ ok: true });
    expect(fake.proof.otpVerifiedAt).not.toBeNull();

    // Replay is refused by the conditional write.
    expect(await verifyOtp(generated.proofId, generated.otp)).toEqual({
      ok: false,
      error: "already_verified",
    });
  });

  it("rejects a wrong code and records the attempt", async () => {
    fake.proof = {
      id: "proof-1",
      otpHash: "salt:deadbeef",
      otpExpiresAt: new Date(Date.now() + 60_000),
      otpVerifiedAt: null,
      otpAttempts: 0,
    };
    const result = await verifyOtp("proof-1", "000000");
    expect(result).toEqual({ ok: false, error: "mismatch" });
    expect(fake.proof.otpAttempts).toBe(1);
  });

  it("locks out after five failed attempts", async () => {
    fake.proof = {
      id: "proof-1",
      otpHash: "salt:deadbeef",
      otpExpiresAt: new Date(Date.now() + 60_000),
      otpVerifiedAt: null,
      otpAttempts: 5,
    };
    expect(await verifyOtp("proof-1", "000000")).toEqual({
      ok: false,
      error: "too_many_attempts",
    });
    expect(fake.updates).toHaveLength(0);
  });

  it("rejects expired codes", async () => {
    fake.proof = {
      id: "proof-1",
      otpHash: "salt:deadbeef",
      otpExpiresAt: new Date(Date.now() - 1_000),
      otpVerifiedAt: null,
      otpAttempts: 0,
    };
    expect(await verifyOtp("proof-1", "000000")).toEqual({ ok: false, error: "expired" });
  });

  it("refuses to verify a missing proof", async () => {
    fake.proof = null;
    expect(await verifyOtp("proof-404", "123456")).toEqual({ ok: false, error: "not_found" });
  });
});
