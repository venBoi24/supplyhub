import "server-only";

import { logger } from "@/lib/logging/logger";
import { getDatabase } from "@/server/db/client";
import { auditDelivery } from "@/server/delivery/audit";
import { transitionShipment } from "@/server/delivery/shipments";
import type { PickupConfirmationParty } from "@/generated/prisma/enums";

const PICKED_UP_OR_LATER = [
  "PICKED_UP",
  "IN_TRANSIT",
  "OUT_FOR_DELIVERY",
  "ARRIVED_AT_DESTINATION",
  "DELIVERED",
] as const;

export interface PickupConfirmationInput {
  shipmentId: string;
  actorId: string;
  party: PickupConfirmationParty;
  /** Whatever the confirming device reported, or absent — never inferred. */
  latitude?: number | null;
  longitude?: number | null;
  accuracyMeters?: number | null;
}

export type PickupConfirmationOutcome =
  { ok: true; confirmed: boolean; pickedUp: boolean } | { ok: false; error: string };

/**
 * The two-party pickup handover for independent-courier shipments.
 *
 * Each side records its own confirmation — the owning seller after physically handing the
 * parcel over, the assigned courier after physically receiving it — and the shipment only
 * becomes `PICKED_UP` once both rows exist. The unique `(shipment, party)` key makes a
 * repeated click idempotent, and the state transition itself is the conditional write in
 * `transitionShipment`, so concurrent confirmations still produce exactly one pickup.
 * There is deliberately no pickup code: the buyer's single completion code comes later.
 */
export async function confirmPickup(
  input: PickupConfirmationInput,
): Promise<PickupConfirmationOutcome> {
  const db = getDatabase();

  const shipment = await db.shipment.findUnique({
    where: { id: input.shipmentId },
    select: {
      id: true,
      status: true,
      providerType: true,
      vendor: { select: { ownerId: true } },
      assignments: {
        where: { isActive: true },
        select: { id: true, courier: { select: { userId: true } } },
      },
    },
  });
  if (!shipment) return { ok: false, error: "not_found" };
  if (shipment.providerType !== "SUPPLYHUB_COURIER") {
    return { ok: false, error: "two_party_not_applicable" };
  }

  const assignment = shipment.assignments[0] ?? null;

  if (input.party === "SELLER") {
    // Only the shop that owns this shipment may confirm its own handover.
    if (shipment.vendor.ownerId !== input.actorId) return { ok: false, error: "forbidden" };
  } else {
    // Only the courier holding the active assignment may confirm receipt — never the seller.
    if (!assignment?.courier || assignment.courier.userId !== input.actorId) {
      return { ok: false, error: "forbidden" };
    }
  }

  const alreadyPickedUp = PICKED_UP_OR_LATER.includes(
    shipment.status as (typeof PICKED_UP_OR_LATER)[number],
  );
  if (shipment.status !== "ARRIVED_AT_PICKUP" && !alreadyPickedUp) {
    return { ok: false, error: "not_arrived" };
  }

  await db.$transaction(async (tx) => {
    const result = await tx.shipmentPickupConfirmation.createMany({
      data: [
        {
          shipmentId: shipment.id,
          assignmentId: assignment?.id ?? null,
          party: input.party,
          actorId: input.actorId,
          latitude: input.latitude ?? null,
          longitude: input.longitude ?? null,
          accuracyMeters: input.accuracyMeters ?? null,
        },
      ],
      skipDuplicates: true,
    });

    if (result.count > 0) {
      await auditDelivery(tx, {
        actorId: input.actorId,
        action: "SHIPMENT_PICKUP_CONFIRMED",
        targetType: "shipment",
        targetId: shipment.id,
        metadata: {
          party: input.party,
          hasCoordinates: input.latitude != null && input.longitude != null,
        },
      });
    }
    return result.count > 0;
  });

  const confirmations = await db.shipmentPickupConfirmation.findMany({
    where: { shipmentId: shipment.id },
    select: { party: true },
  });
  const bothConfirmed =
    confirmations.some((row) => row.party === "SELLER") &&
    confirmations.some((row) => row.party === "COURIER");

  if (!bothConfirmed) {
    logger.info("delivery.pickup.confirmation_recorded", {
      shipmentId: shipment.id,
      party: input.party,
      outstanding: true,
    });
    return { ok: true, confirmed: true, pickedUp: false };
  }

  if (alreadyPickedUp) return { ok: true, confirmed: true, pickedUp: true };

  const transition = await transitionShipment({
    shipmentId: shipment.id,
    to: "PICKED_UP",
    actorId: input.actorId,
    actorRole: input.party === "SELLER" ? "SELLER" : "COURIER",
    latitude: input.latitude ?? undefined,
    longitude: input.longitude ?? undefined,
    note: "two_party_handover",
  });

  if (!transition.ok) {
    // A concurrent confirmation may have completed the pickup between our read and write;
    // that is success, not an error, as long as the shipment really moved on.
    const fresh = await db.shipment.findUnique({
      where: { id: shipment.id },
      select: { status: true },
    });
    if (fresh && PICKED_UP_OR_LATER.includes(fresh.status as (typeof PICKED_UP_OR_LATER)[number])) {
      return { ok: true, confirmed: true, pickedUp: true };
    }
    return { ok: false, error: transition.error ?? "unknown" };
  }

  logger.info("delivery.pickup.completed", {
    shipmentId: shipment.id,
    confirmedBy: input.party,
  });
  return { ok: true, confirmed: true, pickedUp: true };
}
