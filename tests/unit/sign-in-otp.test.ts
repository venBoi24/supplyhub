// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- Fake Prisma facade for OTP unit tests; no database is contacted. */

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  db: {} as any,
  deliver: vi.fn(),
}));

vi.mock("@/server/db/client", () => ({ getDatabase: () => state.db }));
vi.mock("@/server/email/account-email", () => ({ deliverAccountEmail: state.deliver }));
vi.mock("@/lib/logging/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import {
  OTP_MAX_ATTEMPTS,
  OTP_MAX_SENDS_PER_HOUR,
  OTP_TTL_MS,
  findPendingOtpContext,
  findPendingOtpId,
  getSignInOtpState,
  issueSignInOtp,
  verifySignInOtp,
} from "@/server/auth/sign-in-otp";

interface Row {
  id: string;
  userId: string;
  provider: string;
  providerAccountId: string;
  email: string;
  intentRole: string | null;
  nextPath: string | null;
  salt: string;
  codeHash: string;
  attempts: number;
  expiresAt: Date;
  verifiedAt: Date | null;
  createdAt: Date;
}

let rows: Row[];
let sequence = 0;

function matches(row: Row, where: Record<string, unknown>): boolean {
  return Object.entries(where).every(([key, condition]) => {
    const value = row[key as keyof Row];

    if (condition === null) {
      return value === null;
    }

    if (condition instanceof Date) {
      return value instanceof Date && value.getTime() === condition.getTime();
    }

    if (typeof condition === "object") {
      return Object.entries(condition as Record<string, unknown>).every(([operator, operand]) => {
        if (operator === "gt") return (value as Date) > (operand as Date);
        if (operator === "lt") return (value as number) < (operand as number);
        throw new Error(`unsupported operator: ${operator}`);
      });
    }

    return value === condition;
  });
}

function newest(rows: Row[]): Row | undefined {
  return [...rows].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
}

function makeDb() {
  const db: any = {
    signInOtp: {
      findFirst: async (args: any) => newest(rows.filter((row) => matches(row, args.where))) ?? null,
      findUnique: async (args: any) =>
        rows.find((row) => row.id === args.where.id) ?? null,
      count: async (args: any) => rows.filter((row) => matches(row, args.where)).length,
      create: async (args: any) => {
        const row: Row = {
          id: `otp-${++sequence}`,
          attempts: 0,
          verifiedAt: null,
          createdAt: new Date(),
          ...args.data,
        };
        rows.push(row);
        return row;
      },
      updateMany: async (args: any) => {
        const targets = rows.filter((row) => matches(row, args.where));

        for (const row of targets) {
          if (args.data?.attempts?.increment) row.attempts += args.data.attempts.increment;
          if ("verifiedAt" in (args.data ?? {})) row.verifiedAt = args.data.verifiedAt;
        }

        return { count: targets.length };
      },
      deleteMany: async (args: any) => {
        const before = rows.length;
        rows = rows.filter((row) => !matches(row, args.where));
        return { count: before - rows.length };
      },
      delete: async (args: any) => {
        rows = rows.filter((row) => row.id !== args.where.id);
        return { count: 1 };
      },
    },
    $transaction: async (callback: any) => callback(db),
  };

  return db;
}

function issuedCode(): string {
  const call = state.deliver.mock.calls.at(-1)?.[0] as { otp: string };
  return call.otp;
}

beforeEach(() => {
  rows = [];
  sequence = 0;
  state.db = makeDb();
  state.deliver.mockReset();
  state.deliver.mockResolvedValue(true);
});

describe("issueSignInOtp", () => {
  it("stores a salted hash and emails the plain code once", async () => {
    const result = await issueSignInOtp({
      userId: "user-1",
      provider: "google",
      providerAccountId: "google-9",
      email: "seller@example.com",
      intentRole: "SELLER",
      nextPath: "/studio",
    });

    expect(result.ok).toBe(true);
    expect(rows).toHaveLength(1);
    expect(state.deliver).toHaveBeenCalledTimes(1);
    expect(state.deliver).toHaveBeenCalledWith(
      expect.objectContaining({ purpose: "sign-in-otp", to: "seller@example.com" }),
    );

    const code = issuedCode();
    expect(code).toMatch(/^\d{6}$/);
    expect(rows[0]!.codeHash).not.toContain(code);
    expect(rows[0]!.codeHash).toHaveLength(64);
    expect(rows[0]!.salt).toBeTruthy();
    expect(rows[0]!.intentRole).toBe("SELLER");
    expect(rows[0]!.nextPath).toBe("/studio");
    expect(rows[0]!.expiresAt.getTime()).toBeGreaterThan(Date.now() + OTP_TTL_MS - 60_000);
  });

  it("reuses the code issued moments ago instead of sending a second email", async () => {
    const first = await issueSignInOtp({
      userId: "user-1",
      provider: "google",
      providerAccountId: "google-9",
      email: "seller@example.com",
    });
    const second = await issueSignInOtp({
      userId: "user-1",
      provider: "google",
      providerAccountId: "google-9",
      email: "seller@example.com",
    });

    expect(second).toEqual(first);
    expect(rows).toHaveLength(1);
    expect(state.deliver).toHaveBeenCalledTimes(1);
  });

  it("refuses more than the hourly send budget", async () => {
    for (let index = 0; index < OTP_MAX_SENDS_PER_HOUR; index += 1) {
      const issued = await issueSignInOtp({
        userId: "user-1",
        provider: "google",
        providerAccountId: "google-9",
        email: "seller@example.com",
      });
      expect(issued.ok).toBe(true);
      // Age the row past the reuse window so the next call is counted as a new send.
      rows[rows.length - 1]!.createdAt = new Date(Date.now() - 31_000);
      rows[rows.length - 1]!.verifiedAt = new Date();
    }

    const blocked = await issueSignInOtp({
      userId: "user-1",
      provider: "google",
      providerAccountId: "google-9",
      email: "seller@example.com",
    });

    expect(blocked).toEqual({ ok: false, error: "rate_limited" });
    expect(state.deliver).toHaveBeenCalledTimes(OTP_MAX_SENDS_PER_HOUR);
  });

  it("replaces an older outstanding code so only one is live", async () => {
    await issueSignInOtp({
      userId: "user-1",
      provider: "google",
      providerAccountId: "google-9",
      email: "seller@example.com",
    });
    rows[0]!.createdAt = new Date(Date.now() - 61_000);

    await issueSignInOtp({
      userId: "user-1",
      provider: "google",
      providerAccountId: "google-9",
      email: "seller@example.com",
    });

    expect(rows).toHaveLength(1);
    expect(rows[0]!.verifiedAt).toBeNull();
  });

  it("removes the row when the email cannot be delivered", async () => {
    state.deliver.mockResolvedValue(false);

    const result = await issueSignInOtp({
      userId: "user-1",
      provider: "google",
      providerAccountId: "google-9",
      email: "seller@example.com",
    });

    expect(result).toEqual({ ok: false, error: "delivery_failed" });
    expect(rows).toHaveLength(0);
  });
});

describe("verifySignInOtp", () => {
  async function issue() {
    await issueSignInOtp({
      userId: "user-1",
      provider: "google",
      providerAccountId: "google-9",
      email: "seller@example.com",
      intentRole: "COURIER",
      nextPath: null,
    });

    return issuedCode();
  }

  it("accepts the issued code exactly once", async () => {
    const code = await issue();

    const success = await verifySignInOtp({ userId: "user-1", code });

    expect(success.ok).toBe(true);
    expect(success.ok && success.otp.providerAccountId).toBe("google-9");
    expect(success.ok && success.otp.intentRole).toBe("COURIER");
    expect(rows[0]!.verifiedAt).toBeInstanceOf(Date);

    const replay = await verifySignInOtp({ userId: "user-1", code });
    expect(replay.ok).toBe(false);
    expect(rows[0]!.attempts).toBe(1);
  });

  it("caps guesses and then refuses the code", async () => {
    await issue();

    for (let index = 0; index < OTP_MAX_ATTEMPTS; index += 1) {
      const wrong = await verifySignInOtp({ userId: "user-1", code: "000000" });
      expect(wrong.ok).toBe(false);
    }

    expect(rows[0]!.attempts).toBe(OTP_MAX_ATTEMPTS);

    const exhausted = await verifySignInOtp({ userId: "user-1", code: issuedCode() });
    expect(exhausted).toEqual({ ok: false, error: "too_many_attempts" });
  });

  it("refuses an expired code without marking it verified", async () => {
    const code = await issue();
    rows[0]!.expiresAt = new Date(Date.now() - 1_000);

    const result = await verifySignInOtp({ userId: "user-1", code });

    expect(result).toEqual({ ok: false, error: "expired" });
    expect(rows[0]!.verifiedAt).toBeNull();
  });

  it("reports no code for an account that never started a social sign-in", async () => {
    const result = await verifySignInOtp({ userId: "ghost", code: "123456" });

    expect(result).toEqual({ ok: false, error: "not_found" });
  });
});

describe("pending code lookup", () => {
  it("exposes the outstanding row for resends and the jwt callback", async () => {
    const issued = await issueSignInOtp({
      userId: "user-1",
      provider: "google",
      providerAccountId: "google-9",
      email: "seller@example.com",
    });

    expect(issued.ok).toBe(true);
    if (!issued.ok) return;

    expect(await findPendingOtpId("user-1")).toBe(issued.otpId);
    expect(await findPendingOtpContext("user-1")).toMatchObject({
      userId: "user-1",
      provider: "google",
      providerAccountId: "google-9",
    });
    expect(await getSignInOtpState(issued.otpId)).toEqual({ state: "pending" });

    await verifySignInOtp({ userId: "user-1", code: issuedCode() });

    const state = await getSignInOtpState(issued.otpId);
    expect(state.state).toBe("verified");
    expect(await findPendingOtpId("user-1")).toBeNull();
    expect(await getSignInOtpState("missing-id")).toEqual({ state: "missing" });
  });
});
