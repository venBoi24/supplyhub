import "server-only";

import crypto from "node:crypto";

import { getDatabase } from "@/server/db/client";
import { logger } from "@/lib/logging/logger";
import { auditDelivery } from "@/server/delivery/audit";

const OTP_TTL_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const MAX_GENERATIONS_PER_HOUR = 5;

function hashOtp(otp: string, salt: string): string {
  return crypto
    .createHash("sha256")
    .update(salt + ":" + otp)
    .digest("hex");
}

/**
 * Generate a delivery OTP. Uses a cryptographically secure RNG, stores only a salted
 * hash, expires after 10 minutes, and rate-limits generation per shipment.
 */
export async function generateOtp(
  shipmentId: string,
  capturedById: string,
): Promise<{ ok: true; otp: string; proofId: string } | { ok: false; error: string }> {
  const db = getDatabase();

  const recent = await db.deliveryProof.count({
    where: {
      shipmentId,
      type: "OTP",
      createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) },
    },
  });
  if (recent >= MAX_GENERATIONS_PER_HOUR) {
    return { ok: false, error: "rate_limited" };
  }

  const salt = crypto.randomBytes(16).toString("hex");
  const otp = String(crypto.randomInt(100000, 1000000));
  const hash = hashOtp(otp, salt);

  const proof = await db.$transaction(async (tx) => {
    const created = await tx.deliveryProof.create({
      data: {
        shipmentId,
        type: "OTP",
        attempt: recent + 1,
        otpHash: `${salt}:${hash}`,
        otpExpiresAt: new Date(Date.now() + OTP_TTL_MS),
        otpAttempts: 0,
        capturedById,
      },
    });

    await auditDelivery(tx, {
      actorId: capturedById,
      action: "DELIVERY_PROOF_RECORDED",
      targetType: "shipment",
      targetId: shipmentId,
      metadata: { proofId: created.id, type: "OTP", stage: "generated" },
    });

    return created;
  });

  logger.info("delivery.proof.otp.generated", { shipmentId, proofId: proof.id });
  // The plain OTP is returned to the caller for delivery through the existing email
  // transport. It is never logged or persisted in plain text.
  return { ok: true, otp, proofId: proof.id };
}

export async function verifyOtp(
  proofId: string,
  submittedOtp: string,
): Promise<{ ok: boolean; error?: string }> {
  const db = getDatabase();
  const proof = await db.deliveryProof.findUnique({ where: { id: proofId } });
  if (!proof || !proof.otpHash || !proof.otpExpiresAt) {
    return { ok: false, error: "not_found" };
  }
  if (proof.otpVerifiedAt) return { ok: false, error: "already_verified" };
  if (proof.otpExpiresAt < new Date()) return { ok: false, error: "expired" };
  if (proof.otpAttempts >= MAX_ATTEMPTS) return { ok: false, error: "too_many_attempts" };

  const [salt, hash] = proof.otpHash.split(":");
  const submittedHash = hashOtp(submittedOtp, salt ?? "");

  await db.deliveryProof.update({
    where: { id: proofId },
    data: { otpAttempts: { increment: 1 } },
  });

  if (submittedHash !== hash) {
    logger.warn("delivery.proof.otp.mismatch", { proofId });
    return { ok: false, error: "mismatch" };
  }

  // Conditional write prevents a replay from marking the same proof verified twice.
  const result = await db.deliveryProof.updateMany({
    where: { id: proofId, otpVerifiedAt: null },
    data: { otpVerifiedAt: new Date() },
  });
  if (result.count === 0) return { ok: false, error: "already_verified" };

  logger.info("delivery.proof.otp.verified", { proofId });
  return { ok: true };
}

export async function isProofVerified(shipmentId: string): Promise<boolean> {
  const db = getDatabase();
  const verified = await db.deliveryProof.findFirst({
    where: { shipmentId, otpVerifiedAt: { not: null } },
    select: { id: true },
  });
  return Boolean(verified);
}
