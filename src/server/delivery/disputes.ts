import "server-only";

import { logger } from "@/lib/logging/logger";
import { getDatabase } from "@/server/db/client";
import { auditDelivery } from "@/server/delivery/audit";
import { notifyAdmins, notifyUser } from "@/server/delivery/notifications";
import type { DeliveryDisputeParty, DeliveryDisputeStatus } from "@/generated/prisma/enums";

export interface OpenDisputeInput {
  shipmentId: string;
  actorId: string;
  reason: string;
  detail?: string | null;
}

export type DisputeOutcome = { ok: true; disputeId: string } | { ok: false; error: string };

/**
 * Open an exception about a shipment — a stuck handover, a disputed receipt or a disputed
 * fee. This is the support path the workflow promises when one side will not confirm or the
 * buyer will not provide the completion code: the shipment is never forced forward, a record
 * exists, and administrators get a queue. The party is derived from the caller's real
 * relationship to the shipment, never accepted from the form.
 */
export async function openShipmentDispute(input: OpenDisputeInput): Promise<DisputeOutcome> {
  const db = getDatabase();
  const shipment = await db.shipment.findUnique({
    where: { id: input.shipmentId },
    select: {
      id: true,
      shipmentNumber: true,
      order: { select: { customerId: true } },
      vendor: { select: { ownerId: true } },
      assignments: {
        where: { isActive: true },
        select: {
          courier: { select: { userId: true } },
          company: { select: { userId: true } },
        },
      },
    },
  });
  if (!shipment) return { ok: false, error: "not_found" };

  const assignment = shipment.assignments[0] ?? null;
  let party: DeliveryDisputeParty;
  if (shipment.order.customerId === input.actorId) party = "BUYER";
  else if (shipment.vendor.ownerId === input.actorId) party = "SELLER";
  else if (assignment?.courier?.userId === input.actorId) party = "COURIER";
  else if (assignment?.company?.userId === input.actorId) party = "DELIVERY_COMPANY";
  else return { ok: false, error: "forbidden" };

  const alreadyOpen = await db.deliveryDispute.findFirst({
    where: {
      shipmentId: shipment.id,
      openedById: input.actorId,
      status: { in: ["OPEN", "UNDER_REVIEW"] },
    },
    select: { id: true },
  });
  if (alreadyOpen) return { ok: false, error: "already_open" };

  const dispute = await db.$transaction(async (tx) => {
    const created = await tx.deliveryDispute.create({
      data: {
        shipmentId: shipment.id,
        openedById: input.actorId,
        party,
        reason: input.reason,
        detail: input.detail ?? null,
      },
      select: { id: true },
    });

    await auditDelivery(tx, {
      actorId: input.actorId,
      action: "DELIVERY_DISPUTE_OPENED",
      targetType: "shipment",
      targetId: shipment.id,
      metadata: { disputeId: created.id, party, reason: input.reason },
    });
    return created;
  });

  await notifyAdmins({
    type: "delivery.dispute.opened",
    titleKey: "delivery.notifications.disputeOpened.title",
    bodyKey: "delivery.notifications.disputeOpened.body",
    data: { shipmentNumber: shipment.shipmentNumber, disputeId: dispute.id },
    dedupeKey: `dispute:${dispute.id}`,
  });

  logger.info("delivery.dispute.opened", {
    disputeId: dispute.id,
    shipmentId: shipment.id,
    party,
  });
  return { ok: true, disputeId: dispute.id };
}

export interface ResolveDisputeInput {
  disputeId: string;
  adminId: string;
  outcome: Extract<DeliveryDisputeStatus, "RESOLVED" | "REJECTED" | "CLOSED">;
  resolution: string;
}

/**
 * Administrator resolution. The record keeps who resolved it, why, and when; the audit row
 * is what pins the decision. No money moves and no shipment status changes here — those
 * remain separate, audited actions.
 */
export async function resolveShipmentDispute(input: ResolveDisputeInput): Promise<DisputeOutcome> {
  const db = getDatabase();
  const dispute = await db.deliveryDispute.findUnique({
    where: { id: input.disputeId },
    select: {
      id: true,
      status: true,
      openedById: true,
      shipmentId: true,
      shipment: { select: { shipmentNumber: true } },
    },
  });
  if (!dispute) return { ok: false, error: "not_found" };
  if (
    dispute.status === "RESOLVED" ||
    dispute.status === "REJECTED" ||
    dispute.status === "CLOSED"
  ) {
    return { ok: false, error: "already_resolved" };
  }

  await db.$transaction(async (tx) => {
    await tx.deliveryDispute.update({
      where: { id: dispute.id },
      data: {
        status: input.outcome,
        resolution: input.resolution,
        resolvedById: input.adminId,
        resolvedAt: new Date(),
      },
    });

    await auditDelivery(tx, {
      actorId: input.adminId,
      action: "DELIVERY_DISPUTE_RESOLVED",
      targetType: "shipment",
      targetId: dispute.shipmentId,
      metadata: { disputeId: dispute.id, outcome: input.outcome },
    });
  });

  await notifyUser({
    userId: dispute.openedById,
    type: "delivery.dispute.resolved",
    titleKey: "delivery.notifications.disputeResolved.title",
    bodyKey: "delivery.notifications.disputeResolved.body",
    data: { shipmentNumber: dispute.shipment.shipmentNumber, disputeId: dispute.id },
    dedupeKey: `dispute:${dispute.id}:resolved`,
  });

  logger.info("delivery.dispute.resolved", {
    disputeId: dispute.id,
    outcome: input.outcome,
  });
  return { ok: true, disputeId: dispute.id };
}

export async function listShipmentDisputes(shipmentId: string) {
  return getDatabase().deliveryDispute.findMany({
    where: { shipmentId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      party: true,
      status: true,
      reason: true,
      detail: true,
      resolution: true,
      createdAt: true,
      resolvedAt: true,
      openedBy: { select: { name: true } },
      resolvedBy: { select: { name: true } },
    },
  });
}

export async function listOpenDisputes() {
  return getDatabase().deliveryDispute.findMany({
    where: { status: { in: ["OPEN", "UNDER_REVIEW", "AWAITING_EVIDENCE"] } },
    orderBy: { createdAt: "asc" },
    take: 100,
    select: {
      id: true,
      party: true,
      status: true,
      reason: true,
      detail: true,
      createdAt: true,
      shipment: { select: { id: true, shipmentNumber: true, status: true } },
      openedBy: { select: { name: true, email: true } },
    },
  });
}

export async function countOpenDisputes(): Promise<number> {
  return getDatabase().deliveryDispute.count({
    where: { status: { in: ["OPEN", "UNDER_REVIEW", "AWAITING_EVIDENCE"] } },
  });
}
