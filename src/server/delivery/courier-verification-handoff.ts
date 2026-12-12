import "server-only";

import { randomBytes } from "node:crypto";

import { logger } from "@/lib/logging/logger";
import { isCourierHandoffAllowed } from "@/features/delivery/verification-rules";
import { getDatabase } from "@/server/db/client";
import { AUTH_RATE_LIMITS } from "@/server/security/auth-rate-limits";
import { consumeRateLimits } from "@/server/security/rate-limit";
import {
  hashVerificationHandoffToken,
  handoffIsWellFormed,
} from "@/server/vendors/verification-handoff";

import { loadCourierOnboardingRow } from "./courier-onboarding-row";

import { CourierHandoffSlot } from "@/generated/prisma/enums";

/**
 * The desktop-to-phone handoff for courier verification captures.
 *
 * Mirrors the seller mechanism exactly, because the security story is the same: a 32-byte random
 * token is shown once as a QR and a URL, stored only as its SHA-256, valid for ten minutes, bound
 * to the courier who issued it and to one document slot, single-use, and it is NOT a login. The
 * phone redeems it only from the courier's own signed-in session, so a scan on a stranger's device
 * opens a sign-in page and nothing else.
 *
 * Two columns extend the vendor row for the six-state desktop panel: `startedAt` (the phone opened
 * its camera) survives a reload and is visible across serverless instances, and `cancelledAt`
 * tells a deliberate retire apart from a natural expiry.
 */

export const COURIER_HANDOFF_LIFETIME_MS = 10 * 60 * 1000;
export const COURIER_HANDOFF_MAX_ATTEMPTS = 5;

const HANDOFF_TOKEN_BYTES = 32;

function createHandoffToken(): string {
  return randomBytes(HANDOFF_TOKEN_BYTES).toString("base64url");
}

export type CourierHandoffIssueOutcome =
  | { ok: true; token: string; expiresAt: Date; slot: CourierHandoffSlot }
  | {
      ok: false;
      reason: "no_application" | "step_closed" | "suspended" | "rate_limited" | "bad_slot";
    };

/**
 * Mints a link for one slot, retiring every earlier live one for the same courier so only one QR
 * is ever scannable — the seller rule, kept because a courier holding two live codes gains nothing.
 */
export async function issueCourierHandoff(
  actorId: string,
  slot: string,
): Promise<CourierHandoffIssueOutcome> {
  const row = await loadCourierOnboardingRow(actorId);

  if (!row || !row.courierId || !row.applicationId) return { ok: false, reason: "no_application" };
  if (row.profileStatus === "SUSPENDED") return { ok: false, reason: "suspended" };
  if (row.applicationStatus !== "DRAFT") return { ok: false, reason: "step_closed" };

  // The enum is the validator: a value outside the generated labels never reaches the write.
  if (!isCourierHandoffSlot(slot)) return { ok: false, reason: "bad_slot" };
  // Only the selfie is handoff-eligible; documents are uploaded directly on the device in hand.
  if (!isCourierHandoffAllowed(slot)) return { ok: false, reason: "bad_slot" };

  if (
    !consumeRateLimits([
      {
        key: `courier-handoff:${actorId}`,
        rule: AUTH_RATE_LIMITS.courierVerificationHandoffByUser,
      },
    ])
  ) {
    return { ok: false, reason: "rate_limited" };
  }

  const token = createHandoffToken();
  const tokenHash = hashVerificationHandoffToken(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + COURIER_HANDOFF_LIFETIME_MS);

  await getDatabase().$transaction(async (transaction) => {
    await transaction.courierVerificationHandoff.updateMany({
      where: { courierId: row.courierId, redeemedAt: null, expiresAt: { gt: now } },
      data: { expiresAt: now },
    });

    await transaction.courierVerificationHandoff.deleteMany({
      where: {
        courierId: row.courierId,
        expiresAt: { lt: new Date(now.getTime() - COURIER_HANDOFF_LIFETIME_MS) },
      },
    });

    await transaction.courierVerificationHandoff.create({
      data: { courierId: row.courierId, createdById: actorId, slot, tokenHash, expiresAt },
    });
  });

  logger.info("delivery.courier_handoff_issued", {
    actorId,
    courierId: row.courierId,
    slot,
  });

  return { ok: true, token, expiresAt, slot };
}

export type CourierHandoffRedeemOutcome =
  | { status: "claimed"; courierName: string; slot: CourierHandoffSlot }
  | { status: "other-account" }
  | { status: "invalid" };

/**
 * Spends a link. The same three refusals as the seller flow: a foreign probe is counted but never
 * burns the code; expiry and prior spend make it unusable; only the courier's own session consumes
 * it, through a guarded update so two devices scanning one QR cannot both claim it.
 */
export async function redeemCourierHandoff(input: {
  token: string;
  actorId: string | null;
}): Promise<CourierHandoffRedeemOutcome> {
  if (!input.actorId || !handoffIsWellFormed(input.token)) return { status: "invalid" };

  const database = getDatabase();
  const tokenHash = hashVerificationHandoffToken(input.token);
  const now = new Date();

  const record = await database.courierVerificationHandoff.findUnique({
    where: { tokenHash },
    select: {
      id: true,
      slot: true,
      expiresAt: true,
      redeemedAt: true,
      attempts: true,
      courier: { select: { id: true, legalName: true, userId: true } },
    },
  });

  if (!record) return { status: "invalid" };

  if (
    !consumeRateLimits([
      {
        key: `courier-handoff-redeem:${record.id}`,
        rule: AUTH_RATE_LIMITS.courierVerificationHandoffRedeemByToken,
      },
    ])
  ) {
    return { status: "invalid" };
  }

  const owner = record.courier.userId === input.actorId;

  if (record.redeemedAt)
    return owner
      ? { status: "claimed", courierName: record.courier.legalName, slot: record.slot }
      : { status: "invalid" };

  // A cancelled link shortened its own expiry; one test covers both retirement paths.
  if (record.expiresAt <= now) return { status: "invalid" };

  if (record.attempts >= COURIER_HANDOFF_MAX_ATTEMPTS) {
    logger.warn("delivery.courier_handoff_locked", {
      handoffId: record.id,
      courierId: record.courier.id,
      attempts: record.attempts,
    });
    return { status: "invalid" };
  }

  if (!owner) {
    await database.courierVerificationHandoff.update({
      where: { id: record.id },
      data: { attempts: { increment: 1 } },
    });

    logger.warn("delivery.courier_handoff_foreign", {
      actorId: input.actorId,
      courierId: record.courier.id,
    });

    return { status: "other-account" };
  }

  const spent = await database.courierVerificationHandoff.updateMany({
    where: { id: record.id, redeemedAt: null, expiresAt: { gt: now } },
    data: { redeemedAt: now },
  });

  if (spent.count !== 1) return { status: "invalid" };

  logger.info("delivery.courier_handoff_claimed", {
    actorId: input.actorId,
    courierId: record.courier.id,
  });

  return { status: "claimed", courierName: record.courier.legalName, slot: record.slot };
}

export type CourierHandoffBeatOutcome =
  { ok: true; already: boolean } | { ok: false; reason: "no_handoff" };

/**
 * The phone says "I opened the camera". The beat names the exact link the phone holds, and it only
 * lands when that courier's own session redeemed that link while it is still live — a well-formed
 * dummy token marking somebody else's waiting row is not a beat. Once marked, a repeat is inert.
 */
export async function markCourierHandoffCaptureStarted(input: {
  actorId: string;
  slot: string;
  tokenHash: string;
}): Promise<CourierHandoffBeatOutcome> {
  const row = await loadCourierOnboardingRow(input.actorId);
  if (!row || !isCourierHandoffSlot(input.slot)) return { ok: false, reason: "no_handoff" };

  const database = getDatabase();
  const now = new Date();

  const live = await database.courierVerificationHandoff.findFirst({
    where: {
      tokenHash: input.tokenHash,
      createdById: input.actorId,
      slot: input.slot,
      redeemedAt: { not: null },
      cancelledAt: null,
      expiresAt: { gt: now },
    },
    select: { id: true, startedAt: true },
  });

  if (!live) return { ok: false, reason: "no_handoff" };
  if (live.startedAt) return { ok: true, already: true };

  const marked = await database.courierVerificationHandoff.updateMany({
    where: { id: live.id, startedAt: null },
    data: { startedAt: now },
  });

  return { ok: true, already: marked.count === 0 };
}

/**
 * The desktop retires its own waiting link. A link a phone already claimed cannot be yanked back
 * — that guard is the whole `redeemedAt: null` predicate — and a stale cancel finds nothing.
 */
export async function cancelCourierHandoff(input: {
  actorId: string;
  slot: string;
}): Promise<{ ok: boolean }> {
  if (!isCourierHandoffSlot(input.slot)) return { ok: false };

  const now = new Date();
  const cancelled = await getDatabase().courierVerificationHandoff.updateMany({
    where: {
      createdById: input.actorId,
      slot: input.slot,
      redeemedAt: null,
      cancelledAt: null,
      expiresAt: { gt: now },
    },
    data: { cancelledAt: now, expiresAt: now },
  });

  return { ok: cancelled.count === 1 };
}

export interface CourierHandoffWatchState {
  slot: CourierHandoffSlot;
  issued: boolean;
  redeemed: boolean;
  started: boolean;
  cancelled: boolean;
  expired: boolean;
  frozen: boolean;
  captured: {
    id: string;
    contentType: string;
    byteSize: number;
    createdAt: Date;
  } | null;
  expiresAt: Date | null;
}

/**
 * Everything one desktop panel needs for one slot, read from authoritative rows only. The panel
 * precedence lives in `handoff-panel.ts`; this function never interprets it.
 */
export async function readCourierHandoffWatch(
  actorId: string,
  slot: string,
): Promise<CourierHandoffWatchState | null> {
  if (!isCourierHandoffSlot(slot)) return null;

  const row = await loadCourierOnboardingRow(actorId);
  if (!row || !row.courierId) return null;

  const database = getDatabase();
  const now = new Date();

  const [handoff, document] = await Promise.all([
    database.courierVerificationHandoff.findFirst({
      where: {
        createdById: actorId,
        slot,
        createdAt: { gte: new Date(now.getTime() - COURIER_HANDOFF_LIFETIME_MS) },
      },
      orderBy: { createdAt: "desc" },
      select: { expiresAt: true, redeemedAt: true, startedAt: true, cancelledAt: true },
    }),
    database.courierDocument.findFirst({
      where: { type: slot, courierApplicationId: row.applicationId, deletedAt: null },
      orderBy: { createdAt: "desc" },
      select: { id: true, contentType: true, byteSize: true, createdAt: true },
    }),
  ]);

  return {
    slot,
    issued: handoff !== null,
    redeemed: handoff?.redeemedAt != null,
    started: handoff?.startedAt != null,
    cancelled: handoff?.cancelledAt != null,
    expired: handoff !== null && handoff.redeemedAt === null && handoff.expiresAt <= now,
    frozen: row.applicationStatus !== "DRAFT",
    captured: document
      ? {
          id: document.id,
          contentType: document.contentType,
          byteSize: document.byteSize,
          createdAt: document.createdAt,
        }
      : null,
    expiresAt: handoff?.expiresAt ?? null,
  };
}

export function isCourierHandoffSlot(value: string): value is CourierHandoffSlot {
  return Object.values(CourierHandoffSlot).includes(value as CourierHandoffSlot);
}
