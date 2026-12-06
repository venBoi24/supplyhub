import "server-only";

import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

import { getDatabase } from "@/server/db/client";
import { logger } from "@/lib/logging/logger";
import { deliverAccountEmail } from "@/server/email/account-email";

export const OTP_LENGTH = 6;
export const OTP_TTL_MS = 10 * 60 * 1000;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_MAX_SENDS_PER_HOUR = 5;

// Two Auth.js callbacks, a retry, or an impatient double click must not burn the
// hourly budget or mail two codes for one round trip.
const RESEND_REUSE_WINDOW_MS = 30 * 1000;

export interface SignInOtpRow {
  id: string;
  userId: string;
  provider: string;
  providerAccountId: string;
  email: string;
  intentRole: string | null;
  nextPath: string | null;
}

function hashOtp(code: string, salt: string): string {
  return createHash("sha256").update(`${salt}:${code}`, "utf8").digest("hex");
}

function createOtpCode(): string {
  return String(randomInt(10 ** (OTP_LENGTH - 1), 10 ** OTP_LENGTH));
}

function digestsEqual(left: string, right: string): boolean {
  const a = Buffer.from(left, "hex");
  const b = Buffer.from(right, "hex");

  return a.length === b.length && timingSafeEqual(a, b);
}

export async function issueSignInOtp(input: {
  userId: string;
  provider: string;
  providerAccountId: string;
  email: string;
  intentRole?: string | null;
  nextPath?: string | null;
}): Promise<{ ok: true; otpId: string } | { ok: false; error: "rate_limited" | "delivery_failed" }> {
  const database = getDatabase();
  const now = Date.now();

  const fresh = await database.signInOtp.findFirst({
    where: {
      userId: input.userId,
      verifiedAt: null,
      expiresAt: { gt: new Date(now) },
      createdAt: { gt: new Date(now - RESEND_REUSE_WINDOW_MS) },
    },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });

  if (fresh) {
    return { ok: true, otpId: fresh.id };
  }

  const recent = await database.signInOtp.count({
    where: { userId: input.userId, createdAt: { gt: new Date(now - 60 * 60 * 1000) } },
  });

  if (recent >= OTP_MAX_SENDS_PER_HOUR) {
    logger.warn("auth.sign_in_otp.rate_limited", { userId: input.userId });
    return { ok: false, error: "rate_limited" };
  }

  const salt = randomBytes(16).toString("hex");
  const code = createOtpCode();

  const created = await database.$transaction(async (transaction) => {
    // Only one code may be live per account: an older code stays valid until it is
    // replaced, which would give an attacker two windows instead of one.
    await transaction.signInOtp.deleteMany({ where: { userId: input.userId, verifiedAt: null } });

    return transaction.signInOtp.create({
      data: {
        userId: input.userId,
        provider: input.provider,
        providerAccountId: input.providerAccountId,
        email: input.email,
        intentRole: input.intentRole ?? null,
        nextPath: input.nextPath ?? null,
        salt,
        codeHash: hashOtp(code, salt),
        attempts: 0,
        expiresAt: new Date(now + OTP_TTL_MS),
      },
      select: { id: true },
    });
  });

  const delivered = await deliverAccountEmail({
    purpose: "sign-in-otp",
    to: input.email,
    otp: code,
  });

  if (!delivered) {
    await database.signInOtp.delete({ where: { id: created.id } });
    logger.error("auth.sign_in_otp.delivery_failed", { userId: input.userId, otpId: created.id });
    return { ok: false, error: "delivery_failed" };
  }

  // The plain code lives in memory and in the email only. Never log it.
  logger.info("auth.sign_in_otp.issued", { userId: input.userId, otpId: created.id });

  return { ok: true, otpId: created.id };
}

export type SignInOtpVerification =
  | { ok: true; otp: SignInOtpRow }
  | {
      ok: false;
      error: "not_found" | "expired" | "too_many_attempts" | "mismatch" | "already_verified";
    };

export async function verifySignInOtp(input: {
  userId: string;
  code: string;
}): Promise<SignInOtpVerification> {
  const database = getDatabase();
  const now = new Date();

  const pending = await database.signInOtp.findFirst({
    where: { userId: input.userId, verifiedAt: null },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      userId: true,
      provider: true,
      providerAccountId: true,
      email: true,
      intentRole: true,
      nextPath: true,
      salt: true,
      codeHash: true,
      attempts: true,
      expiresAt: true,
    },
  });

  if (!pending) {
    return { ok: false, error: "not_found" };
  }

  if (pending.expiresAt < now) {
    return { ok: false, error: "expired" };
  }

  // One statement counts the attempt and refuses a sixth: checking first would let two
  // parallel requests both read attempts 4 and then both get a free guess.
  const claimed = await database.signInOtp.updateMany({
    where: { id: pending.id, verifiedAt: null, attempts: { lt: OTP_MAX_ATTEMPTS } },
    data: { attempts: { increment: 1 } },
  });

  if (claimed.count === 0) {
    logger.warn("auth.sign_in_otp.attempts_exhausted", { otpId: pending.id });
    return { ok: false, error: "too_many_attempts" };
  }

  if (!digestsEqual(hashOtp(input.code, pending.salt), pending.codeHash)) {
    logger.warn("auth.sign_in_otp.mismatch", { otpId: pending.id });
    return { ok: false, error: "mismatch" };
  }

  // Conditional write: a replay of the same code finds nothing left to mark.
  const verified = await database.signInOtp.updateMany({
    where: { id: pending.id, verifiedAt: null },
    data: { verifiedAt: now },
  });

  if (verified.count === 0) {
    return { ok: false, error: "already_verified" };
  }

  logger.info("auth.sign_in_otp.verified", { userId: pending.userId, otpId: pending.id });

  return {
    ok: true,
    otp: {
      id: pending.id,
      userId: pending.userId,
      provider: pending.provider,
      providerAccountId: pending.providerAccountId,
      email: pending.email,
      intentRole: pending.intentRole,
      nextPath: pending.nextPath,
    },
  };
}

/**
 * The code the current round trip issued. `issueSignInOtp` deletes every unverified row
 * for the account before inserting, so the newest one is this session's code.
 */
export async function findPendingOtpId(userId: string): Promise<string | null> {
  const context = await findPendingOtpContext(userId);

  return context?.id ?? null;
}

/**
 * Everything needed to re-send a code: the resend action only knows the session's user id,
 * while the provider identity and the role hint live on the outstanding row.
 */
export async function findPendingOtpContext(userId: string): Promise<SignInOtpRow | null> {
  const database = getDatabase();
  const otp = await database.signInOtp.findFirst({
    where: { userId, verifiedAt: null },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      userId: true,
      provider: true,
      providerAccountId: true,
      email: true,
      intentRole: true,
      nextPath: true,
    },
  });

  return otp ?? null;
}

/**
 * Resolved on every session read for social accounts. Once a token carries
 * `otpVerifiedAt` the callback stops asking, so this query runs only while a code is
 * actually outstanding.
 */
export async function getSignInOtpState(
  otpId: string,
): Promise<{ state: "verified"; verifiedAt: Date } | { state: "pending" | "missing" }> {
  const database = getDatabase();
  const otp = await database.signInOtp.findUnique({
    where: { id: otpId },
    select: { verifiedAt: true },
  });

  if (!otp) {
    return { state: "missing" };
  }

  return otp.verifiedAt ? { state: "verified", verifiedAt: otp.verifiedAt } : { state: "pending" };
}
