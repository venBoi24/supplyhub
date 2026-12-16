import "server-only";

import { getDatabase } from "@/server/db/client";
import { logger } from "@/lib/logging/logger";
import { identityBlocksNewAssignments } from "@/features/delivery/identity-rules";
import { auditDelivery } from "@/server/delivery/audit";
import { notifyUser } from "@/server/delivery/notifications";

export interface OfferInput {
  shipmentId: string;
  courierId?: string | null;
  assignedById: string;
  note?: string;
  expiresAt?: Date;
  /** Set when a seller (not an administrator) makes the offer: independent drivers are matching-only. */
  sellerInitiated?: boolean;
}

export interface AcceptResult {
  ok: boolean;
  /** Set once the offer row is known, so the caller can advance matching. */
  shipmentId?: string;
  error?:
    | "not_found"
    | "already_taken"
    | "expired"
    | "ineligible"
    | "not_owner"
    | "out_of_area"
    | "seller_mismatch"
    | "not_approved"
    | "user_inactive"
    | "identity_unverified";
}

/**
 * Create a new offer (PENDING assignment) for a shipment. The partial unique index
 * `shipment_assignments_one_active` (M2) guarantees at most one active assignment
 * per shipment at the database level.
 */
export async function offerAssignment(
  input: OfferInput,
): Promise<{ ok: boolean; id?: string; error?: string }> {
  const db = getDatabase();

  if (!input.courierId) {
    return { ok: false, error: "invalid_target" };
  }

  const shipment = await db.shipment.findUnique({
    where: { id: input.shipmentId },
    select: {
      id: true,
      status: true,
      vendorId: true,
      providerType: true,
      dropoffRegion: true,
    },
  });
  if (!shipment) return { ok: false, error: "shipment_not_found" };

  if (!["PENDING", "READY_FOR_PICKUP", "FAILED"].includes(shipment.status)) {
    return { ok: false, error: "invalid_state" };
  }

  // SupplyHub couriers are chosen by the matching engine and by nobody else.
  if (input.sellerInitiated && shipment.providerType === "SUPPLYHUB_COURIER") {
    return { ok: false, error: "matching_managed" };
  }

  if (input.courierId) {
    const eligibility = await isCourierEligibleForShipment(input.courierId, {
      vendorId: shipment.vendorId,
      dropoffRegion: shipment.dropoffRegion,
    });
    if (!eligibility.eligible) return { ok: false, error: eligibility.reason };
    if (input.sellerInitiated) {
      const courier = await db.courierProfile.findUnique({
        where: { id: input.courierId },
        select: { vendorId: true },
      });
      if (!courier || courier.vendorId !== shipment.vendorId) {
        return { ok: false, error: "seller_mismatch" };
      }
    }
  }

  try {
    const created = await db.$transaction(async (tx) => {
      const a = await tx.shipmentAssignment.create({
        data: {
          shipmentId: input.shipmentId,
          courierId: input.courierId ?? null,
          status: "PENDING",
          isActive: true,
          assignedById: input.assignedById,
          note: input.note ?? null,
          expiresAt: input.expiresAt ?? null,
        },
      });
      await tx.shipment.update({
        where: { id: input.shipmentId },
        data: { status: "ASSIGNED" },
      });
      await auditDelivery(tx, {
        actorId: input.assignedById,
        action: "SHIPMENT_ASSIGNED",
        targetType: "shipment",
        targetId: input.shipmentId,
        metadata: {
          assignmentId: a.id,
          courierId: input.courierId ?? null,
        },
      });
      return a;
    });

    logger.info("shipment.assigned", {
      shipmentId: input.shipmentId,
      assignmentId: created.id,
      courierId: input.courierId,
      actorId: input.assignedById,
    });

    await notifyOffer(input.shipmentId, input.courierId ?? null, created.id);
    return { ok: true, id: created.id };
  } catch (error) {
    if (isUniqueViolation(error)) return { ok: false, error: "already_assigned" };
    logger.error("shipment.assign.failed", {
      shipmentId: input.shipmentId,
      error: String(error),
    });
    return { ok: false, error: "assign_failed" };
  }
}

/**
 * Accept an offer. Conditional write guarantees only one courier wins under concurrency.
 */
export async function acceptAssignment(
  assignmentId: string,
  actorCourierId: string,
): Promise<AcceptResult> {
  const db = getDatabase();

  const assignment = await db.shipmentAssignment.findUnique({
    where: { id: assignmentId },
    select: {
      id: true,
      shipmentId: true,
      courierId: true,
      status: true,
      isActive: true,
      expiresAt: true,
    },
  });

  if (!assignment || !assignment.isActive) return { ok: false, error: "not_found" };
  if (assignment.status !== "PENDING") return { ok: false, error: "already_taken" };
  if (assignment.expiresAt && assignment.expiresAt < new Date()) {
    // The server owns the clock: a late click expires the offer and puts the
    // shipment back on the matching board instead of silently doing nothing.
    await db.shipmentAssignment.update({
      where: { id: assignmentId },
      data: { status: "EXPIRED", isActive: false },
    });
    await db.shipment.updateMany({
      where: { id: assignment.shipmentId, status: "ASSIGNED" },
      data: { status: "READY_FOR_PICKUP" },
    });
    return { ok: false, error: "expired", shipmentId: assignment.shipmentId };
  }

  // Ownership check: only the courier the offer names may accept it. Never trust a
  // client-supplied assignment id — the row decides who is allowed to win it.
  if (assignment.courierId !== actorCourierId) return { ok: false, error: "not_owner" };

  // Courier eligibility: approved + active user + service area + seller ownership.
  const shipment = await db.shipment.findUnique({
    where: { id: assignment.shipmentId },
    select: { vendorId: true, dropoffRegion: true },
  });
  if (!shipment) return { ok: false, error: "not_found" };

  const courierEligibility = await isCourierEligibleForShipment(actorCourierId, shipment);
  if (!courierEligibility.eligible) {
    return { ok: false, error: courierEligibility.reason as AcceptResult["error"] };
  }

  // Conditional write: only succeeds if still PENDING + active.
  const result = await db.shipmentAssignment.updateMany({
    where: { id: assignmentId, status: "PENDING", isActive: true },
    data: { status: "ACCEPTED", courierId: actorCourierId, acceptedAt: new Date() },
  });

  if (result.count === 0) return { ok: false, error: "already_taken" };

  await db.$transaction(async (tx) => {
    await tx.shipment.updateMany({
      where: { id: assignment.shipmentId, status: "ASSIGNED" },
      data: { status: "ACCEPTED" },
    });
    await auditDelivery(tx, {
      actorId: null,
      action: "SHIPMENT_ASSIGNMENT_ACCEPTED",
      targetType: "shipment",
      targetId: assignment.shipmentId,
      metadata: { assignmentId, courierId: actorCourierId },
    });
  });

  await notifySellerOfAcceptance(assignment.shipmentId, actorCourierId, assignmentId);

  logger.info("shipment.assignment.accepted", {
    assignmentId,
    shipmentId: assignment.shipmentId,
    courierId: actorCourierId,
  });

  return { ok: true, shipmentId: assignment.shipmentId };
}

export async function declineAssignment(
  assignmentId: string,
  actorCourierId: string,
  reason?: string,
): Promise<{ ok: boolean; error?: string; shipmentId?: string }> {
  const db = getDatabase();

  const assignment = await db.shipmentAssignment.findUnique({
    where: { id: assignmentId },
    select: {
      id: true,
      shipmentId: true,
      courierId: true,
      status: true,
      isActive: true,
    },
  });

  if (!assignment || !assignment.isActive || assignment.status !== "PENDING") {
    return { ok: false, error: "invalid_state" };
  }

  if (assignment.courierId !== actorCourierId) return { ok: false, error: "not_owner" };

  await db.$transaction(async (tx) => {
    await tx.shipmentAssignment.update({
      where: { id: assignmentId },
      data: {
        status: "DECLINED",
        isActive: false,
        declinedAt: new Date(),
        declineReason: reason ?? null,
      },
    });
    await tx.shipment.updateMany({
      where: { id: assignment.shipmentId, status: "ASSIGNED" },
      data: { status: "READY_FOR_PICKUP" },
    });
    await auditDelivery(tx, {
      actorId: null,
      action: "SHIPMENT_ASSIGNMENT_DECLINED",
      targetType: "shipment",
      targetId: assignment.shipmentId,
      metadata: { assignmentId, courierId: actorCourierId, reason: reason ?? null },
    });
  });

  logger.info("shipment.assignment.declined", { assignmentId, courierId: actorCourierId, reason });
  return { ok: true, shipmentId: assignment.shipmentId };
}

export async function expireAssignment(assignmentId: string): Promise<void> {
  const db = getDatabase();
  await db.shipmentAssignment.updateMany({
    where: { id: assignmentId, status: "PENDING", isActive: true },
    data: { status: "EXPIRED", isActive: false },
  });
}

export async function reassignShipment(
  shipmentId: string,
  newCourierId: string | null,
  adminId: string,
  note?: string,
): Promise<{ ok: boolean; error?: string }> {
  const db = getDatabase();

  if (!newCourierId) return { ok: false, error: "invalid_target" };

  const shipment = await db.shipment.findUnique({
    where: { id: shipmentId },
    select: {
      id: true,
      status: true,
      vendorId: true,
      dropoffRegion: true,
      shipmentNumber: true,
      order: { select: { orderNumber: true } },
    },
  });
  if (!shipment) return { ok: false, error: "shipment_not_found" };

  const eligibility = await isCourierEligibleForShipment(newCourierId, shipment);
  if (!eligibility.eligible) return { ok: false, error: eligibility.reason };

  const active = await db.shipmentAssignment.findFirst({
    where: { shipmentId, isActive: true },
    select: {
      id: true,
      acceptedAt: true,
      courier: { select: { userId: true } },
    },
  });

  const createdId = await db.$transaction(async (tx) => {
    if (active) {
      await tx.shipmentAssignment.update({
        where: { id: active.id },
        data: { isActive: false, status: "CANCELLED" },
      });
    }
    const created = await tx.shipmentAssignment.create({
      data: {
        shipmentId,
        courierId: newCourierId,
        status: "PENDING",
        isActive: true,
        assignedById: adminId,
        note: note ?? null,
      },
      select: { id: true },
    });
    await tx.shipment.update({
      where: { id: shipmentId },
      data: { status: "ASSIGNED" },
    });
    await auditDelivery(tx, {
      actorId: adminId,
      action: "SHIPMENT_REASSIGNED",
      targetType: "shipment",
      targetId: shipmentId,
      metadata: { newCourierId, note: note ?? null },
    });
    return created.id;
  });

  await notifyOffer(shipmentId, newCourierId, createdId);

  // A driver who had already accepted is told the job was taken back; an unanswered offer is
  // simply replaced, the same way a withdrawal stays silent until the driver has accepted.
  if (active?.acceptedAt && active.courier?.userId) {
    await notifyUser({
      userId: active.courier.userId,
      type: "shipment.assignment_withdrawn",
      titleKey: "delivery.notifications.assignmentWithdrawn.title",
      bodyKey: "delivery.notifications.assignmentWithdrawn.body",
      dedupeKey: `shipment:${shipmentId}:withdrawn:${active.id}:${active.courier.userId}`,
      data: { shipmentNumber: shipment.shipmentNumber, orderNumber: shipment.order.orderNumber },
    });
  }

  logger.info("shipment.reassigned", { shipmentId, newCourierId, adminId });
  return { ok: true };
}

async function notifySellerOfAcceptance(
  shipmentId: string,
  courierId: string,
  assignmentId: string,
): Promise<void> {
  const db = getDatabase();
  const shipment = await db.shipment.findUnique({
    where: { id: shipmentId },
    select: {
      shipmentNumber: true,
      vendor: { select: { ownerId: true } },
      assignments: {
        where: { isActive: true },
        select: { courier: { select: { legalName: true } } },
        take: 1,
      },
    },
  });
  if (!shipment) return;

  await notifyUser({
    userId: shipment.vendor.ownerId,
    type: "shipment.matched",
    titleKey: "delivery.notifications.matched.title",
    bodyKey: "delivery.notifications.matched.body",
    dedupeKey: `shipment:${shipmentId}:matched:${courierId}:${assignmentId}`,
    data: { shipmentNumber: shipment.shipmentNumber },
  });
}

async function notifyOffer(
  shipmentId: string,
  courierId: string | null,
  assignmentId: string,
): Promise<void> {
  const db = getDatabase();
  const shipment = await db.shipment.findUnique({
    where: { id: shipmentId },
    select: { shipmentNumber: true, order: { select: { orderNumber: true } } },
  });
  if (!shipment) return;

  const userId = courierId
    ? (await db.courierProfile.findUnique({ where: { id: courierId }, select: { userId: true } }))
        ?.userId
    : null;
  if (!userId) return;

  await notifyUser({
    userId,
    type: "shipment.offer",
    titleKey: "delivery.notifications.offer.title",
    bodyKey: "delivery.notifications.offer.body",
    data: { shipmentNumber: shipment.shipmentNumber, orderNumber: shipment.order.orderNumber },
    dedupeKey: `shipment:${shipmentId}:offer:${userId}:${assignmentId}`,
  });
}

/**
 * Service-area matching: a courier is eligible for a shipment if their operating
 * region/district matches the shipment's dropoff region/district, or the courier
 * has no restriction (empty region). Never fabricates coordinates.
 */
export function isWithinServiceArea(
  courier: { region: string; district: string },
  dropoff: { region: string; district?: string | null },
): boolean {
  if (!courier.region) return true;
  if (courier.region.toLowerCase() !== dropoff.region.toLowerCase()) return false;
  if (
    courier.district &&
    dropoff.district &&
    courier.district.toLowerCase() !== dropoff.district.toLowerCase()
  ) {
    return false;
  }
  return true;
}

/**
 * Only the captures on file decide this, never a status the client shows. A
 * courier whose identity is back under review keeps their existing deliveries
 * but cannot be given new ones until an administrator approves the newest set.
 */
async function hasVerifiedIdentity(courierId: string): Promise<boolean> {
  const documents = await getDatabase().courierDocument.findMany({
    where: { deletedAt: null, courierApplication: { courierId } },
    select: { type: true, status: true, createdAt: true },
  });
  return !identityBlocksNewAssignments(documents);
}

/**
 * Eligibility check for an independent or seller-managed courier for a shipment.
 * Seller-managed couriers may only serve their owning seller's shipments.
 */
export async function isCourierEligibleForShipment(
  courierId: string,
  shipment: { vendorId: string; dropoffRegion: string },
): Promise<{ eligible: boolean; reason?: string }> {
  const db = getDatabase();
  const courier = await db.courierProfile.findUnique({
    where: { id: courierId },
    select: {
      status: true,
      region: true,
      district: true,
      vendorId: true,
      user: { select: { status: true } },
    },
  });

  if (!courier) return { eligible: false, reason: "not_found" };
  if (courier.status !== "APPROVED") return { eligible: false, reason: "not_approved" };
  if (courier.user.status !== "ACTIVE") return { eligible: false, reason: "user_inactive" };
  if (!(await hasVerifiedIdentity(courierId))) {
    return { eligible: false, reason: "identity_unverified" };
  }

  if (courier.vendorId && courier.vendorId !== shipment.vendorId) {
    return { eligible: false, reason: "seller_mismatch" };
  }

  if (
    !isWithinServiceArea(
      { region: courier.region, district: courier.district },
      { region: shipment.dropoffRegion },
    )
  ) {
    return { eligible: false, reason: "out_of_area" };
  }

  return { eligible: true };
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2002"
  );
}
