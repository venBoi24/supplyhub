import "server-only";

import { createHash, randomBytes } from "node:crypto";

import { ACCOUNT_TOKEN_PATTERN } from "@/lib/security/token-format";
import { logger } from "@/lib/logging/logger";
import { getDatabase } from "@/server/db/client";
import { AUTH_RATE_LIMITS } from "@/server/security/auth-rate-limits";
import { consumeRateLimits } from "@/server/security/rate-limit";

import { stepGateFailure, loadOnboardingRow } from "./onboarding-row";

/**
 * The desktop-to-phone handoff for the face capture.
 *
 * A laptop webcam is not a dependable identity capture: the angle is fixed, the resolution is
 * whatever the built-in lens gives, and nothing stops a photo of a photo being held up to it. A
 * phone in the seller's own hand is. So the desktop does the documents, and the selfie step hands
 * off to the phone through a link the seller scans.
 *
 * What the link is: 32 random bytes, shown once as a QR and a URL, stored only as its SHA-256 in
 * `vendor_verification_handoffs`, valid for ten minutes, tied to the shop whose verification it
 * continues, and single-use.
 *
 * What the link is not: a login. Redeeming it proves only that whoever holds it is continuing the
 * handoff they were shown; every read and write behind it still runs on the seller's own signed-in
 * session actor. A scan on a stranger's phone therefore opens a sign-in page, nothing else, and a
 * link that is not yours is refused without being spent.
 */

/**
 * Ten minutes: long enough to pick up the phone lying next to the keyboard, short enough that a
 * link nobody scanned retires itself instead of sitting in the table for an hour.
 */
export const VERIFICATION_HANDOFF_LIFETIME_MS = 10 * 60 * 1000;

/**
 * How many times one link may be offered to the wrong account before it stops answering. The token
 * is 32 random bytes and cannot be guessed, so this is not about brute force — it is about a real
 * link that reached a real wrong person, whose device should not get a free, permanent probe of it.
 */
export const VERIFICATION_HANDOFF_MAX_ATTEMPTS = 5;

const HANDOFF_TOKEN_BYTES = 32;

/** 43 base64url characters, which is the shape `ACCOUNT_TOKEN_PATTERN` already accepts. */
function createHandoffToken(): string {
  return randomBytes(HANDOFF_TOKEN_BYTES).toString("base64url");
}

/** Only the digest is stored, so a read of this table can never produce a working URL. */
export function hashVerificationHandoffToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** Used to say, honestly, that a link is unusable rather than to explain whose it was. */
export function handoffIsWellFormed(token: string): boolean {
  return ACCOUNT_TOKEN_PATTERN.test(token);
}

export type HandoffIssueOutcome =
  | { ok: true; token: string; expiresAt: Date }
  | { ok: false; reason: "no_application" | "step_closed" | "already_reviewed" | "rate_limited" };

export type HandoffRedeemOutcome =
  { status: "claimed"; vendorName: string } | { status: "other-account" } | { status: "invalid" };

/**
 * Mints the link, retiring every earlier live one for the same shop so only one QR is ever
 * scannable.
 *
 * Retirement shortens `expires_at` rather than stamping `redeemed_at`: nothing was claimed, and the
 * record of a spend belongs to the link that was actually spent. Rows that expired a lifetime ago
 * are dropped in the same transaction, which keeps the table bounded without a scheduled job.
 */
export async function issueVerificationHandoff(actorId: string): Promise<HandoffIssueOutcome> {
  const row = await loadOnboardingRow(actorId);

  if (!row) return { ok: false, reason: "no_application" };
  if (row.verificationStatus === "APPROVED") return { ok: false, reason: "already_reviewed" };
  if (stepGateFailure("verification", row)) return { ok: false, reason: "step_closed" };

  if (
    !consumeRateLimits([
      {
        key: `verification-handoff:${actorId}`,
        rule: AUTH_RATE_LIMITS.verificationHandoffByUser,
      },
    ])
  ) {
    return { ok: false, reason: "rate_limited" };
  }

  const token = createHandoffToken();
  const tokenHash = hashVerificationHandoffToken(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + VERIFICATION_HANDOFF_LIFETIME_MS);

  await getDatabase().$transaction(async (transaction) => {
    await transaction.vendorVerificationHandoff.updateMany({
      where: { vendorId: row.id, redeemedAt: null, expiresAt: { gt: now } },
      data: { expiresAt: now },
    });

    await transaction.vendorVerificationHandoff.deleteMany({
      where: {
        vendorId: row.id,
        expiresAt: { lt: new Date(now.getTime() - VERIFICATION_HANDOFF_LIFETIME_MS) },
      },
    });

    await transaction.vendorVerificationHandoff.create({
      data: { vendorId: row.id, createdById: actorId, tokenHash, expiresAt },
    });
  });

  logger.info("vendor.verification_handoff_issued", { actorId, vendorId: row.id });

  // The same value that was written, so the countdown the panel shows cannot drift from the expiry
  // the database enforces.
  return { ok: true, token, expiresAt };
}

/**
 * Spends a link.
 *
 * Three refusals, deliberately distinct. A token that is unknown, or whose shop has changed hands,
 * is refused without being spent — burning another seller's handoff is not something a passing
 * phone gets to do — and each such miss is counted. A token that is expired, or already spent by
 * somebody else, is simply unusable. Only the shop's own seller consumes it, and the consume is a
 * guarded update rather than a read followed by a write, so two tabs scanning one QR cannot both
 * claim it.
 *
 * The page redirects once a link is redeemed, so a back-button or a second server render asks about
 * the same code again. When it is the owner's own spent link the answer is still "claimed" — the
 * handoff did happen — instead of "invalid", which would send a seller off to mint a replacement
 * for nothing.
 */
export async function redeemVerificationHandoff(input: {
  token: string;
  actorId: string | null;
}): Promise<HandoffRedeemOutcome> {
  if (!handoffIsWellFormed(input.token)) return { status: "invalid" };

  const database = getDatabase();
  const tokenHash = hashVerificationHandoffToken(input.token);
  const now = new Date();

  const record = await database.vendorVerificationHandoff.findUnique({
    where: { tokenHash },
    select: {
      id: true,
      expiresAt: true,
      redeemedAt: true,
      attempts: true,
      vendor: { select: { id: true, name: true, ownerId: true } },
    },
  });

  if (!record) return { status: "invalid" };

  if (
    !consumeRateLimits([
      {
        key: `verification-handoff-redeem:${record.id}`,
        rule: AUTH_RATE_LIMITS.verificationHandoffRedeemByToken,
      },
    ])
  ) {
    return { status: "invalid" };
  }

  const owner = record.vendor.ownerId === input.actorId;

  if (record.redeemedAt)
    return owner ? { status: "claimed", vendorName: record.vendor.name } : { status: "invalid" };

  if (record.expiresAt <= now) return { status: "invalid" };

  if (record.attempts >= VERIFICATION_HANDOFF_MAX_ATTEMPTS) {
    logger.warn("vendor.verification_handoff_locked", {
      handoffId: record.id,
      vendorId: record.vendor.id,
      attempts: record.attempts,
    });
    return { status: "invalid" };
  }

  if (!owner) {
    await database.vendorVerificationHandoff.update({
      where: { id: record.id },
      data: { attempts: { increment: 1 } },
    });

    logger.warn("vendor.verification_handoff_foreign", {
      actorId: input.actorId,
      vendorId: record.vendor.id,
    });

    return { status: "other-account" };
  }

  const spent = await database.vendorVerificationHandoff.updateMany({
    where: { id: record.id, redeemedAt: null, expiresAt: { gt: now } },
    data: { redeemedAt: now },
  });

  if (spent.count !== 1) return { status: "invalid" };

  logger.info("vendor.verification_handoff_claimed", {
    actorId: input.actorId,
    vendorId: record.vendor.id,
  });

  return { status: "claimed", vendorName: record.vendor.name };
}
