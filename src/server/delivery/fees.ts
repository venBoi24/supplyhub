import "server-only";

import { getDatabase } from "@/server/db/client";
import { logger } from "@/lib/logging/logger";
import { auditDelivery } from "@/server/delivery/audit";
import { isCourierUniqueError } from "@/server/delivery/courier-onboarding-row";
import type { DeliveryFeeCollectionMethod } from "@/generated/prisma/enums";

/**
 * Delivery fees are recorded, never collected. The buyer pays the product through
 * SupplyHub's checkout, but the delivery fee is a direct buyer → delivery-person payment —
 * cash or the courier's own mobile money — so nothing here holds, transfers, settles or
 * commissions fee funds, and no payment-provider credential is ever involved. The rows this
 * module writes are the record of what was expected, what was actually paid, and how the
 * buyer confirmed receipt.
 *
 * Confirmation is proof-bound on purpose: a fee record only reaches `CONFIRMED` together
 * with the delivery OTP the buyer typed, linked through the exact `delivery_proofs` row that
 * was verified. There is no path to a confirmed record without that proof, and the unique
 * constraints (one record per shipment, one proof never confirming twice) make duplicate
 * confirmations impossible even under a replayed request.
 */

export type FeeOutcome = { ok: true; feeRecordId: string } | { ok: false; error: string };

/** Non-empty, every entry a known method; duplicates collapse. */
export function normalizeFeeCollectionMethods(
  methods: readonly string[],
): DeliveryFeeCollectionMethod[] | null {
  const allowed = ["CASH", "MOBILE_MONEY", "OTHER"];
  if (methods.length === 0) return null;
  for (const method of methods) {
    if (!allowed.includes(method)) return null;
  }
  return [...new Set(methods)] as DeliveryFeeCollectionMethod[];
}

/**
 * The courier states which payment methods they accept. The buyer is shown these as the
 * payment instructions beside the expected fee; SupplyHub never mediates the money.
 */
export async function setFeeCollectionMethods(
  courierId: string,
  actorId: string,
  methods: readonly DeliveryFeeCollectionMethod[],
): Promise<{ ok: boolean; error?: string }> {
  const db = getDatabase();

  const profile = await db.courierProfile.findUnique({
    where: { id: courierId },
    select: { userId: true },
  });
  if (!profile) return { ok: false, error: "not_found" };
  if (profile.userId !== actorId) return { ok: false, error: "forbidden" };

  await db.courierProfile.update({
    where: { id: courierId },
    data: { feeCollectionMethods: [...methods] },
  });

  logger.info("delivery.fee.methods_updated", { courierId, methods: [...methods] });
  return { ok: true };
}

export interface RecordDeliveryFeeInput {
  actorId: string;
  courierId: string;
  shipmentId: string;
  /** Decimal string at the boundary, never a float. */
  actualFee: string;
  collectionMethod: DeliveryFeeCollectionMethod;
  /** Optional evidence reference from the direct payment (e.g. a mobile-money receipt). */
  transactionReference?: string | null;
  /**
   * Set only by the OTP completion path, together with the verified proof row. The
   * fallback path (a fee recorded before or without the code) stays `PENDING`.
   */
  otpProofId?: string | null;
}

/**
 * Record the actual delivery fee for a shipment. One record per shipment: a later write on
 * an undecided record updates it, a write on a confirmed record is refused, and a second
 * confirmation through a different proof is refused by the unique proof link.
 */
export async function recordDeliveryFee(input: RecordDeliveryFeeInput): Promise<FeeOutcome> {
  const db = getDatabase();

  const shipment = await db.shipment.findUnique({
    where: { id: input.shipmentId },
    select: {
      id: true,
      deliveryFee: true,
      currency: true,
      assignments: { where: { isActive: true }, select: { courierId: true } },
    },
  });
  if (!shipment) return { ok: false, error: "shipment_not_found" };
  // The delivering courier is the active assignee; a courier cannot record a fee against a
  // shipment they are not on.
  if (!shipment.assignments.some((assignment) => assignment.courierId === input.courierId)) {
    return { ok: false, error: "not_owner" };
  }

  const confirm = Boolean(input.otpProofId);
  if (input.otpProofId) {
    // The only road to a confirmed record: the exact OTP proof for this shipment, already
    // verified by the buyer's code. Nothing else can carry `confirmationStatus: CONFIRMED`.
    const proof = await db.deliveryProof.findUnique({
      where: { id: input.otpProofId },
      select: { shipmentId: true, otpVerifiedAt: true },
    });
    if (!proof || proof.shipmentId !== input.shipmentId || !proof.otpVerifiedAt) {
      return { ok: false, error: "proof_required" };
    }
  }

  const existing = await db.deliveryFeeRecord.findUnique({
    where: { shipmentId: input.shipmentId },
    select: { id: true, confirmationStatus: true },
  });
  if (existing?.confirmationStatus === "CONFIRMED") {
    return { ok: false, error: "fee_already_confirmed" };
  }

  const now = new Date();
  // `undefined` leaves an already-recorded reference untouched on the update path.
  const transactionReference =
    input.transactionReference === undefined ? undefined : (input.transactionReference ?? null);
  const data = {
    actualFee: input.actualFee,
    collectionMethod: input.collectionMethod,
    transactionReference,
    confirmationStatus: confirm ? ("CONFIRMED" as const) : ("PENDING" as const),
    confirmedAt: confirm ? now : null,
    otpProofId: input.otpProofId ?? null,
  };

  let recordId: string;
  try {
    if (existing) {
      await db.deliveryFeeRecord.update({ where: { id: existing.id }, data });
      recordId = existing.id;
    } else {
      const created = await db.deliveryFeeRecord.create({
        data: {
          shipmentId: input.shipmentId,
          courierId: input.courierId,
          expectedFee: String(shipment.deliveryFee),
          currency: shipment.currency,
          recordedById: input.actorId,
          ...data,
        },
        select: { id: true },
      });
      recordId = created.id;
    }
  } catch (error) {
    // The unique proof link: a replayed confirmation through the same or another proof
    // cannot open a second confirmed record.
    if (isCourierUniqueError(error)) return { ok: false, error: "fee_already_confirmed" };
    throw error;
  }

  await auditDelivery(db, {
    actorId: input.actorId,
    action: confirm ? "DELIVERY_FEE_CONFIRMED" : "DELIVERY_FEE_RECORDED",
    targetType: "delivery_fee",
    targetId: recordId,
    metadata: {
      shipmentId: input.shipmentId,
      courierId: input.courierId,
      collectionMethod: input.collectionMethod,
      confirmationStatus: confirm ? "CONFIRMED" : "PENDING",
    },
  });

  logger.info(confirm ? "delivery.fee.confirmed" : "delivery.fee.recorded", {
    shipmentId: input.shipmentId,
    courierId: input.courierId,
  });
  return { ok: true, feeRecordId: recordId };
}

/**
 * What the buyer is shown while the delivery is in flight: the expected fee, and the
 * payment instructions, which are simply the collection methods the courier said they
 * accept. The fee never flows through SupplyHub — this is display only.
 */
export async function getDeliveryFeeView(shipmentId: string): Promise<{
  expectedFee: string;
  currency: string;
  collectionMethods: DeliveryFeeCollectionMethod[];
  actualFee: string | null;
  collectionMethod: DeliveryFeeCollectionMethod | null;
  confirmed: boolean;
} | null> {
  const shipment = await getDatabase().shipment.findUnique({
    where: { id: shipmentId },
    select: {
      deliveryFee: true,
      currency: true,
      assignments: {
        where: { isActive: true },
        select: { courier: { select: { feeCollectionMethods: true } } },
      },
      deliveryFeeRecord: {
        select: { actualFee: true, collectionMethod: true, confirmationStatus: true },
      },
    },
  });
  if (!shipment) return null;

  return {
    expectedFee: String(shipment.deliveryFee),
    currency: shipment.currency,
    collectionMethods: [...(shipment.assignments[0]?.courier?.feeCollectionMethods ?? [])],
    actualFee:
      shipment.deliveryFeeRecord?.actualFee == null
        ? null
        : String(shipment.deliveryFeeRecord.actualFee),
    collectionMethod: shipment.deliveryFeeRecord?.collectionMethod ?? null,
    confirmed: shipment.deliveryFeeRecord?.confirmationStatus === "CONFIRMED",
  };
}

/**
 * Confirm the fee record the courier wrote before requesting the completion code. Only the
 * exact verified OTP proof for this shipment may confirm it, and the record must already
 * carry the reported amount and method — there is no path from an empty record to CONFIRMED.
 */
export async function confirmDeliveryFeeWithProof(input: {
  shipmentId: string;
  proofId: string;
  actorId: string;
}): Promise<FeeOutcome> {
  const db = getDatabase();

  const proof = await db.deliveryProof.findUnique({
    where: { id: input.proofId },
    select: { shipmentId: true, otpVerifiedAt: true },
  });
  if (!proof || proof.shipmentId !== input.shipmentId || !proof.otpVerifiedAt) {
    return { ok: false, error: "proof_required" };
  }

  const existing = await db.deliveryFeeRecord.findUnique({
    where: { shipmentId: input.shipmentId },
    select: { id: true, confirmationStatus: true, actualFee: true, collectionMethod: true },
  });
  if (!existing) return { ok: false, error: "fee_required" };
  if (existing.actualFee === null || !existing.collectionMethod) {
    return { ok: false, error: "fee_required" };
  }
  if (existing.confirmationStatus === "CONFIRMED") {
    return { ok: true, feeRecordId: existing.id };
  }

  try {
    await db.deliveryFeeRecord.update({
      where: { id: existing.id },
      data: {
        confirmationStatus: "CONFIRMED",
        confirmedAt: new Date(),
        otpProofId: input.proofId,
      },
    });
  } catch (error) {
    // The unique proof link refuses a second confirmation through a different proof.
    if (isCourierUniqueError(error)) return { ok: false, error: "fee_already_confirmed" };
    throw error;
  }

  await auditDelivery(db, {
    actorId: input.actorId,
    action: "DELIVERY_FEE_CONFIRMED",
    targetType: "delivery_fee",
    targetId: existing.id,
    metadata: {
      shipmentId: input.shipmentId,
      collectionMethod: existing.collectionMethod,
      confirmationStatus: "CONFIRMED",
    },
  });

  logger.info("delivery.fee.confirmed", { shipmentId: input.shipmentId });
  return { ok: true, feeRecordId: existing.id };
}

/** Decimal(12,2) at most: plain digits, optionally two places. */
export const FEE_AMOUNT_PATTERN = /^\d{1,10}(\.\d{1,2})?$/;
