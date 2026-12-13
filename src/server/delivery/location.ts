import "server-only";

import { getDatabase } from "@/server/db/client";
import { logger } from "@/lib/logging/logger";

/** Positions are kept only while the parcel is on the road; see `pruneLocationHistory`. */
export const LOCATION_RETENTION_DAYS = 7;

export const LOCATION_SHARING_STATUSES = [
  "PICKED_UP",
  "IN_TRANSIT",
  "OUT_FOR_DELIVERY",
  "ARRIVED_AT_DESTINATION",
] as const;

export type LocationSharingStatus = (typeof LOCATION_SHARING_STATUSES)[number];

export function isLocationSharingActive(status: string): status is LocationSharingStatus {
  return (LOCATION_SHARING_STATUSES as readonly string[]).includes(status);
}

export interface PublishLocationInput {
  shipmentId: string;
  courierId: string;
  latitude: number;
  longitude: number;
  accuracyMeters?: number | null;
}

export type PublishLocationOutcome =
  { ok: true; recordedAt: Date } | { ok: false; error: "not_found" | "forbidden" | "not_active" };

/**
 * Append one position report from the assigned courier.
 *
 * The row carries the shipment/assignment/courier linkage, the fix timestamp and the
 * device-reported accuracy, and the courier's profile keeps the single latest fix the
 * matching engine and tracking page already read. Sharing is refused outside the active
 * delivery window, which is what stops location after completion or cancellation without
 * needing a second stop signal. Coordinates come from the courier's device only — this
 * function never invents or interpolates a position.
 */
export async function publishCourierLocation(
  input: PublishLocationInput,
): Promise<PublishLocationOutcome> {
  const db = getDatabase();

  const shipment = await db.shipment.findUnique({
    where: { id: input.shipmentId },
    select: {
      id: true,
      status: true,
      assignments: {
        where: { isActive: true, courierId: input.courierId },
        select: { id: true },
      },
    },
  });
  if (!shipment) return { ok: false, error: "not_found" };
  if (shipment.assignments.length === 0) return { ok: false, error: "forbidden" };
  if (!isLocationSharingActive(shipment.status)) return { ok: false, error: "not_active" };

  const now = new Date();
  const assignmentId = shipment.assignments[0]?.id ?? null;

  await db.$transaction([
    db.shipmentLocationPing.create({
      data: {
        shipmentId: shipment.id,
        assignmentId,
        courierId: input.courierId,
        latitude: input.latitude,
        longitude: input.longitude,
        accuracyMeters: input.accuracyMeters ?? null,
        recordedAt: now,
      },
    }),
    db.courierProfile.update({
      where: { id: input.courierId },
      data: {
        lastLatitude: input.latitude,
        lastLongitude: input.longitude,
        lastLocationAt: now,
      },
    }),
    // Consent is stamped the first time the courier actually shares, and never rewritten.
    db.courierProfile.updateMany({
      where: { id: input.courierId, locationConsentAt: null },
      data: { locationConsentAt: now },
    }),
  ]);

  logger.debug("delivery.location.published", {
    shipmentId: shipment.id,
    courierId: input.courierId,
    accuracyMeters: input.accuracyMeters ?? null,
  });

  return { ok: true, recordedAt: now };
}

/**
 * Drop positions older than the retention window. The tracking page and matching engine
 * only ever read the latest fix, so the trail exists for operational review, not history.
 */
export async function pruneLocationHistory(now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - LOCATION_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const result = await getDatabase().shipmentLocationPing.deleteMany({
    where: { recordedAt: { lt: cutoff } },
  });
  return result.count;
}

/**
 * Retention sweep for the shared scheduler tick. Until 20261213010000 is applied the pings
 * table does not exist, and pruning must never take the matching sweep down with it.
 */
export async function pruneLocationHistoryBestEffort(now = new Date()): Promise<number> {
  try {
    const pruned = await pruneLocationHistory(now);
    if (pruned > 0) logger.info("delivery.location.pruned", { pruned });
    return pruned;
  } catch (error) {
    logger.warn("delivery.location.prune_skipped", { error: String(error) });
    return 0;
  }
}

export async function getLastLocationPing(shipmentId: string) {
  return getDatabase().shipmentLocationPing.findFirst({
    where: { shipmentId },
    orderBy: { recordedAt: "desc" },
    select: { latitude: true, longitude: true, accuracyMeters: true, recordedAt: true },
  });
}
