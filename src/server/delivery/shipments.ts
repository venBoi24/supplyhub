import "server-only";

import { getDatabase } from "@/server/db/client";
import { logger } from "@/lib/logging/logger";
import { auditDelivery } from "@/server/delivery/audit";
import { startMatching } from "@/server/delivery/matching";
import { notifyUser } from "@/server/delivery/notifications";
import {
  canTransition,
  isRetryTransition,
  isTerminal,
  requiresProof,
  type ShipmentActor,
} from "@/server/delivery/transitions";
import type { ShipmentStatus } from "@/generated/prisma/enums";

export interface TransitionContext {
  isSellerDelivery: boolean;
  isStorePickup: boolean;
}

export interface TransitionInput {
  shipmentId: string;
  to: ShipmentStatus;
  actorId: string;
  actorRole: ShipmentActor;
  note?: string;
  failureReason?: string;
  latitude?: number;
  longitude?: number;
}

const ACTIVE_STATUSES = [
  "PENDING",
  "READY_FOR_PICKUP",
  "ASSIGNED",
  "ACCEPTED",
  "ARRIVED_AT_PICKUP",
  "ARRIVED_AT_DESTINATION",
] as const;

const PICKED_UP_STATUSES = [
  "PICKED_UP",
  "IN_TRANSIT",
  "OUT_FOR_DELIVERY",
  "ARRIVED_AT_DESTINATION",
  "DELIVERED",
] as const;

export async function transitionShipment(
  input: TransitionInput,
): Promise<{ ok: boolean; error?: string }> {
  const db = getDatabase();

  const shipment = await db.shipment.findUnique({
    where: { id: input.shipmentId },
    select: {
      id: true,
      status: true,
      providerType: true,
      deliveryMethod: true,
      orderId: true,
      vendorId: true,
      failureCount: true,
    },
  });

  if (!shipment) return { ok: false, error: "not_found" };
  if (isTerminal(shipment.status)) return { ok: false, error: "terminal" };

  const isSellerDelivery =
    shipment.providerType === "SELLER" && shipment.deliveryMethod !== "STORE_PICKUP";
  const isStorePickup = shipment.deliveryMethod === "STORE_PICKUP";
  const ctx: TransitionContext = { isSellerDelivery, isStorePickup };

  if (!canTransition(shipment.status, input.to, input.actorRole, ctx)) {
    return { ok: false, error: "invalid_transition" };
  }

  if (requiresProof(shipment.status, input.to)) {
    const verified = await db.deliveryProof.findFirst({
      where: { shipmentId: shipment.id, otpVerifiedAt: { not: null } },
      select: { id: true },
    });
    if (!verified) return { ok: false, error: "proof_required" };
  }

  // Independent-courier pickups are two-party: the shipment only becomes PICKED_UP once the
  // seller's handover and the courier's receipt confirmations both exist. The check runs
  // here, not only in the UI, so a direct call cannot skip a party.
  if (input.to === "PICKED_UP" && shipment.providerType === "SUPPLYHUB_COURIER") {
    const confirmations = await db.shipmentPickupConfirmation.count({
      where: { shipmentId: shipment.id },
    });
    if (confirmations < 2) return { ok: false, error: "pickup_pending" };
  }

  // Completion needs the fee collection on record: the courier reports the fee before the
  // buyer is asked for the completion code, and DELIVERED must not exist without it.
  if (input.to === "DELIVERED" && shipment.providerType === "SUPPLYHUB_COURIER") {
    const fee = await db.deliveryFeeRecord.findUnique({
      where: { shipmentId: shipment.id },
      select: { actualFee: true, collectionMethod: true },
    });
    if (!fee || fee.actualFee === null || !fee.collectionMethod) {
      return { ok: false, error: "fee_required" };
    }
  }

  const retry = isRetryTransition(shipment.status, input.to);
  const newAttempt = (shipment.failureCount ?? 0) + 1;

  const updated = await db.$transaction(async (tx) => {
    // Conditional write: only apply if the status has not changed since we read it.
    const claimed = await tx.shipment.updateMany({
      where: { id: shipment.id, status: shipment.status },
      data: {
        status: input.to,
        ...(input.to === "READY_FOR_PICKUP" ? { readyForPickupAt: new Date() } : {}),
        ...(input.to === "PICKED_UP" ? { pickedUpAt: new Date() } : {}),
        ...(input.to === "DELIVERED" ? { deliveredAt: new Date() } : {}),
        ...(input.to === "FAILED"
          ? {
              failedAt: new Date(),
              failureReason: input.failureReason as never,
              failureNote: input.note ?? null,
              failureCount: newAttempt,
            }
          : {}),
        ...(input.to === "RETURNED" ? { returnedAt: new Date() } : {}),
        ...(input.to === "CANCELLED" ? { cancelledAt: new Date() } : {}),
      },
    });

    if (claimed.count === 0) return false;

    await tx.shipmentStatusHistory.create({
      data: {
        shipmentId: shipment.id,
        fromStatus: shipment.status,
        toStatus: input.to,
        attemptNumber: newAttempt,
        failureReason: input.to === "FAILED" ? (input.failureReason as never) : null,
        actorId: input.actorId,
        note: input.note ?? null,
        latitude: input.latitude ?? null,
        longitude: input.longitude ?? null,
      },
    });

    // An accepted assignment completes when the shipment is delivered.
    if (input.to === "DELIVERED") {
      await tx.shipmentAssignment.updateMany({
        where: { shipmentId: shipment.id, status: "ACCEPTED", isActive: true },
        data: { status: "COMPLETED", isActive: false, completedAt: new Date() },
      });
    }

    await auditDelivery(tx, {
      actorId: input.actorId,
      action:
        input.to === "DELIVERED"
          ? "SHIPMENT_DELIVERED"
          : input.to === "FAILED"
            ? "SHIPMENT_FAILED"
            : input.to === "CANCELLED"
              ? "SHIPMENT_CANCELLED"
              : input.to === "RETURNED"
                ? "SHIPMENT_RETURNED"
                : input.to === "READY_FOR_PICKUP"
                  ? "SHIPMENT_READY_FOR_PICKUP"
                  : "SHIPMENT_STATUS_UPDATED",
      targetType: "shipment",
      targetId: shipment.id,
      metadata: {
        from: shipment.status,
        to: input.to,
        attempt: newAttempt,
        retry,
        actorRole: input.actorRole,
      },
    });

    return true;
  });

  if (!updated) return { ok: false, error: "stale_state" };

  logger.info("shipment.status.transition", {
    shipmentId: shipment.id,
    from: shipment.status,
    to: input.to,
    actorId: input.actorId,
    actorRole: input.actorRole,
  });

  await recomputeOrderFulfillment(shipment.orderId);
  await notifyShipmentEvent(shipment.id, input.to);

  // Packed and platform-delivered: the matching engine takes over. A failure here
  // must never undo a valid packing step, so it is logged and left to the sweeps.
  if (input.to === "READY_FOR_PICKUP" && shipment.providerType === "SUPPLYHUB_COURIER") {
    try {
      await startMatching(shipment.id);
    } catch (error) {
      logger.error("delivery.match.start_failed", {
        shipmentId: shipment.id,
        error: String(error),
      });
    }
  }

  return { ok: true };
}

async function notifyShipmentEvent(shipmentId: string, to: ShipmentStatus): Promise<void> {
  const db = getDatabase();
  const shipment = await db.shipment.findUnique({
    where: { id: shipmentId },
    select: {
      shipmentNumber: true,
      orderId: true,
      order: { select: { customerId: true, orderNumber: true } },
      vendor: { select: { ownerId: true } },
      assignments: {
        where: { isActive: true },
        select: {
          courier: { select: { userId: true } },
          company: { select: { userId: true } },
        },
        take: 1,
      },
    },
  });
  if (!shipment) return;

  const assignment = shipment.assignments[0];
  const recipient = {
    buyerId: shipment.order.customerId,
    vendorOwnerId: shipment.vendor.ownerId,
    courierUserId: assignment?.courier?.userId ?? null,
    companyUserId: assignment?.company?.userId ?? null,
  };

  const base = {
    type: `shipment.${to.toLowerCase()}`,
    titleKey: `delivery.notifications.${to.toLowerCase()}.title`,
    bodyKey: `delivery.notifications.${to.toLowerCase()}.body`,
    data: {
      shipmentNumber: shipment.shipmentNumber,
      orderNumber: shipment.order.orderNumber,
    },
  } as const;

  const targets: string[] = [recipient.buyerId];
  if (
    to === "DELIVERED" ||
    to === "FAILED" ||
    to === "RETURNED" ||
    to === "ARRIVED_AT_PICKUP" ||
    to === "PICKED_UP"
  ) {
    targets.push(recipient.vendorOwnerId);
  }

  await Promise.all(
    [...new Set(targets)].map((userId) =>
      notifyUser({
        userId,
        type: base.type,
        titleKey: base.titleKey,
        bodyKey: base.bodyKey,
        data: base.data,
        dedupeKey: `shipment:${shipmentId}:${to}:${userId}`,
      }),
    ),
  );
}

export async function recomputeOrderFulfillment(orderId: string): Promise<void> {
  const db = getDatabase();

  const shipments = await db.shipment.findMany({
    where: { orderId },
    select: { status: true },
  });

  if (shipments.length === 0) return;

  const allDelivered = shipments.every((s) => s.status === "DELIVERED");
  const allPickedUpOrDelivered = shipments.every((s) =>
    PICKED_UP_STATUSES.includes(s.status as (typeof PICKED_UP_STATUSES)[number]),
  );

  const derived: "PROCESSING" | "SHIPPED" | "DELIVERED" = allDelivered
    ? "DELIVERED"
    : allPickedUpOrDelivered
      ? "SHIPPED"
      : "PROCESSING";

  const vendorOrders = await db.vendorOrder.findMany({
    where: { orderId },
    select: { id: true },
  });

  for (const vo of vendorOrders) {
    const voShipments = await db.shipment.findMany({
      where: { vendorOrderId: vo.id },
      select: { status: true },
    });
    if (voShipments.length === 0) continue;

    const voAllDelivered = voShipments.every((s) => s.status === "DELIVERED");
    const voAllPickedUp = voShipments.every((s) =>
      PICKED_UP_STATUSES.includes(s.status as (typeof PICKED_UP_STATUSES)[number]),
    );

    const voDerived: "PROCESSING" | "SHIPPED" | "DELIVERED" = voAllDelivered
      ? "DELIVERED"
      : voAllPickedUp
        ? "SHIPPED"
        : "PROCESSING";

    await db.vendorOrder.update({ where: { id: vo.id }, data: { status: voDerived } });
  }

  // Only upgrade Order.status; never auto-cancel.
  const order = await db.order.findUnique({ where: { id: orderId }, select: { status: true } });
  if (
    order &&
    order.status !== "CANCELLED" &&
    order.status !== "EXPIRED" &&
    order.status !== "AWAITING_PAYMENT"
  ) {
    const rank: Record<string, number> = { PROCESSING: 1, SHIPPED: 2, DELIVERED: 3 };
    if ((rank[derived] ?? 0) > (rank[order.status] ?? 0)) {
      await db.order.update({ where: { id: orderId }, data: { status: derived } });
    }
  }
}

export async function getShipmentAccessResource(shipmentId: string): Promise<{
  customerId: string;
  vendorId: string;
  courierIds: string[];
  companyIds: string[];
} | null> {
  const db = getDatabase();
  const shipment = await db.shipment.findUnique({
    where: { id: shipmentId },
    select: {
      vendorId: true,
      order: { select: { customerId: true } },
      assignments: {
        where: { isActive: true },
        select: { courierId: true, companyId: true },
      },
    },
  });
  if (!shipment) return null;

  return {
    customerId: shipment.order.customerId,
    vendorId: shipment.vendorId,
    courierIds: shipment.assignments
      .map((a) => a.courierId)
      .filter((id): id is string => Boolean(id)),
    companyIds: shipment.assignments
      .map((a) => a.companyId)
      .filter((id): id is string => Boolean(id)),
  };
}

export async function getShipmentTimeline(shipmentId: string) {
  const db = getDatabase();
  return db.shipmentStatusHistory.findMany({
    where: { shipmentId },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      fromStatus: true,
      toStatus: true,
      attemptNumber: true,
      failureReason: true,
      note: true,
      createdAt: true,
      actor: { select: { name: true, role: true } },
    },
  });
}

export async function expireDueAssignments(now = new Date()): Promise<number> {
  const db = getDatabase();
  const due = await db.shipmentAssignment.findMany({
    where: { status: "PENDING", isActive: true, expiresAt: { lte: now } },
    select: { id: true, shipmentId: true },
    take: 100,
  });

  let expired = 0;
  for (const assignment of due) {
    const result = await db.shipmentAssignment.updateMany({
      where: { id: assignment.id, status: "PENDING", isActive: true },
      data: { status: "EXPIRED", isActive: false },
    });
    if (result.count === 0) continue;
    expired += 1;

    // Put the shipment back on the dispatch board if nothing else is active.
    const active = await db.shipmentAssignment.count({
      where: { shipmentId: assignment.shipmentId, isActive: true },
    });
    if (active === 0) {
      await db.shipment.updateMany({
        where: { id: assignment.shipmentId, status: "ASSIGNED" },
        data: { status: "READY_FOR_PICKUP" },
      });
    }
  }

  return expired;
}

export async function withdrawAssignment(
  shipmentId: string,
  actorId: string,
): Promise<{ ok: boolean; error?: string }> {
  const db = getDatabase();
  const active = await db.shipmentAssignment.findFirst({
    where: { shipmentId, isActive: true },
    select: { id: true },
  });
  if (!active) return { ok: false, error: "no_active_assignment" };

  await db.$transaction(async (tx) => {
    await tx.shipmentAssignment.update({
      where: { id: active.id },
      data: { status: "CANCELLED", isActive: false },
    });
    await tx.shipment.updateMany({
      where: { id: shipmentId, status: "ASSIGNED" },
      data: { status: "READY_FOR_PICKUP" },
    });
    await auditDelivery(tx, {
      actorId,
      action: "SHIPMENT_REASSIGNED",
      targetType: "shipment",
      targetId: shipmentId,
      metadata: { event: "assignment_withdrawn", assignmentId: active.id },
    });
  });

  return { ok: true };
}

export function isShipmentActiveStatus(status: ShipmentStatus): boolean {
  return ACTIVE_STATUSES.includes(status as (typeof ACTIVE_STATUSES)[number]);
}

const CANCELLABLE_STATUSES: readonly ShipmentStatus[] = [
  "PENDING",
  "READY_FOR_PICKUP",
  "ASSIGNED",
  "ACCEPTED",
  "ARRIVED_AT_PICKUP",
];

/**
 * Cancel a shipment before it is picked up. Authorization is enforced by the caller;
 * this method re-checks the state and applies a conditional write.
 */
export async function cancelShipment(
  shipmentId: string,
  actorId: string,
  reason: string,
): Promise<{ ok: boolean; error?: string }> {
  const db = getDatabase();
  const shipment = await db.shipment.findUnique({
    where: { id: shipmentId },
    select: { id: true, status: true, orderId: true },
  });
  if (!shipment) return { ok: false, error: "not_found" };
  if (!CANCELLABLE_STATUSES.includes(shipment.status)) {
    return { ok: false, error: "invalid_transition" };
  }

  const updated = await db.$transaction(async (tx) => {
    const claimed = await tx.shipment.updateMany({
      where: { id: shipmentId, status: shipment.status },
      data: { status: "CANCELLED", cancelledAt: new Date() },
    });
    if (claimed.count === 0) return false;

    await tx.shipmentAssignment.updateMany({
      where: { shipmentId, isActive: true },
      data: { isActive: false, status: "CANCELLED" },
    });

    await tx.shipmentStatusHistory.create({
      data: {
        shipmentId,
        fromStatus: shipment.status,
        toStatus: "CANCELLED",
        actorId,
        note: reason,
      },
    });

    await auditDelivery(tx, {
      actorId,
      action: "SHIPMENT_CANCELLED",
      targetType: "shipment",
      targetId: shipmentId,
      metadata: { from: shipment.status, reason },
    });

    return true;
  });

  if (!updated) return { ok: false, error: "stale_state" };

  await recomputeOrderFulfillment(shipment.orderId);
  await notifyShipmentEvent(shipmentId, "CANCELLED");
  return { ok: true };
}
