import "server-only";

import { getDatabase } from "@/server/db/client";
import { logger } from "@/lib/logging/logger";
import { identityBlocksNewAssignments } from "@/features/delivery/identity-rules";
import {
  OFFER_TTL_MS,
  haversineKm,
  isLocationFresh,
  pickBestCandidate,
  type MatchCandidate,
} from "@/features/delivery/matching-policy";
import { isWithinServiceArea } from "@/server/delivery/assignments";
import { auditDelivery } from "@/server/delivery/audit";
import { notifyAdmins, notifyUser } from "@/server/delivery/notifications";

/**
 * Independent-driver matching. A shipment the platform delivers is offered, one
 * driver at a time, to the eligible independent driver with the earliest estimated
 * arrival at the seller's pickup point. A seller never picks an independent driver:
 * the engine issues a normal PENDING assignment with `assignedById: null` and a
 * 20-second `expiresAt`, the driver accepts it through the existing offer flow, and
 * the database's one-active-assignment index keeps two drivers from ever winning.
 *
 * Every timing decision is server-side. The expiry written here is what
 * `acceptAssignment` checks; the sweeps below are what put a passed offer back on
 * the board and hand it to the next driver. Browsers only display the clock.
 */

const MATCHABLE_PROVIDER = "SUPPLYHUB_COURIER";
const MATCHABLE_STATUS = "READY_FOR_PICKUP";

/** Statuses that keep a driver out of a new round for this shipment. */
const OFFERED_STATUSES: Record<"auto" | "retry", readonly string[]> = {
  /**
   * Automatic advancement never re-offers a lapsed driver, nor one whose job a seller or an
   * administrator took back (`CANCELLED`): a withdrawal would otherwise hand the shipment straight
   * back to the driver it was just pulled from. A driver displaced that way is still reachable —
   * by a direct offer, and by the retry below.
   */
  auto: ["PENDING", "DECLINED", "EXPIRED", "CANCELLED"],
  /** A seller's manual retry re-engages lapsed and withdrawn drivers but respects a decline. */
  retry: ["PENDING", "DECLINED"],
};

export type StartMatchingResult =
  | { ok: true; assignmentId?: string; exhausted?: boolean }
  | {
      ok: false;
      error: "shipment_not_found" | "not_matchable" | "invalid_state" | "already_assigned";
    };

interface ShipmentForMatching {
  id: string;
  status: string;
  providerType: string;
  vendorId: string;
  pickupRegion: string | null;
  dropoffRegion: string;
  pickupLatitude: unknown;
  pickupLongitude: unknown;
  shipmentNumber: string;
  vendor: { ownerId: string };
  order: { orderNumber: string };
}

/**
 * Start (or continue) matching for one shipment. Idempotent: an active assignment
 * short-circuits before any candidate work, so a doubled seller action, a poll and a
 * heartbeat cannot mint two offers.
 */
export async function startMatching(
  shipmentId: string,
  options: { retry?: boolean } = {},
): Promise<StartMatchingResult> {
  const db = getDatabase();

  const shipment = await db.shipment.findUnique({
    where: { id: shipmentId },
    select: {
      id: true,
      status: true,
      providerType: true,
      vendorId: true,
      pickupRegion: true,
      dropoffRegion: true,
      pickupLatitude: true,
      pickupLongitude: true,
      shipmentNumber: true,
      vendor: { select: { ownerId: true } },
      order: { select: { orderNumber: true } },
    },
  });
  if (!shipment) return { ok: false, error: "shipment_not_found" };
  if (shipment.providerType !== MATCHABLE_PROVIDER) return { ok: false, error: "not_matchable" };
  if (shipment.status !== MATCHABLE_STATUS) return { ok: false, error: "invalid_state" };

  const active = await db.shipmentAssignment.findFirst({
    where: { shipmentId: shipment.id, isActive: true },
    select: { id: true },
  });
  if (active) return { ok: false, error: "already_assigned" };

  const excluded = OFFERED_STATUSES[options.retry ? "retry" : "auto"];
  const [candidates, history] = await Promise.all([
    findEligibleCandidates(shipment),
    db.shipmentAssignment.findMany({
      where: { shipmentId: shipment.id, courierId: { not: null } },
      select: { courierId: true, status: true },
    }),
  ]);

  const spentCourierIds = new Set(
    history.filter((row) => excluded.includes(row.status)).map((row) => row.courierId as string),
  );
  const remaining = candidates.filter((candidate) => !spentCourierIds.has(candidate.id));
  const pick = pickBestCandidate(remaining);

  if (!pick) {
    await announceExhaustion(shipment, history.length + 1);
    return { ok: true, exhausted: true };
  }

  const chosen = remaining.find((candidate) => candidate.id === pick.candidateId);
  if (!chosen) return { ok: true, exhausted: true };

  const expiresAt = new Date(Date.now() + OFFER_TTL_MS);
  let assignmentId: string;
  try {
    assignmentId = await db.$transaction(async (tx) => {
      // Claim the shipment first: only the writer that moves READY_FOR_PICKUP to
      // ASSIGNED may create the offer, so a poll racing the driver can't double-offer.
      const claimed = await tx.shipment.updateMany({
        where: { id: shipment.id, status: MATCHABLE_STATUS },
        data: { status: "ASSIGNED" },
      });
      if (claimed.count === 0) throw new MatchAlreadyAssigned();

      // The seller's first delivery notice commits in the same transaction that claims the job,
      // before any driver offer exists. Writing it after commit left a window where a seller could
      // mark the parcel ready and matching could offer it to a driver before the notice landed, and a
      // swallowed notification error could lose it entirely. The dedupe key matches the notice written
      // when the shipment was created, so the normal path still leaves exactly one row.
      await tx.notification.createMany({
        data: [
          {
            userId: shipment.vendor.ownerId,
            type: "shipment.preparation_required",
            titleKey: "delivery.notifications.preparationRequired.title",
            bodyKey: "delivery.notifications.preparationRequired.body",
            dedupeKey: `shipment:${shipment.id}:preparation:${shipment.vendor.ownerId}`,
            data: {
              shipmentNumber: shipment.shipmentNumber,
              orderNumber: shipment.order.orderNumber,
            },
          },
        ],
        skipDuplicates: true,
      });

      const assignment = await tx.shipmentAssignment.create({
        data: {
          shipmentId: shipment.id,
          courierId: chosen.id,
          status: "PENDING",
          isActive: true,
          assignedById: null,
          expiresAt,
          note: pick.ringKm === null ? "auto_match:area" : `auto_match:ring${pick.ringKm}km`,
        },
        select: { id: true },
      });

      await auditDelivery(tx, {
        actorId: null,
        action: "SHIPMENT_ASSIGNED",
        targetType: "shipment",
        targetId: shipment.id,
        metadata: {
          source: "auto_match",
          assignmentId: assignment.id,
          courierId: chosen.id,
          ringKm: pick.ringKm,
          distanceKm: chosen.distanceKm === null ? null : Number(chosen.distanceKm.toFixed(2)),
          expiresAt: expiresAt.toISOString(),
        },
      });

      return assignment.id;
    });
  } catch (error) {
    if (error instanceof MatchAlreadyAssigned || isUniqueViolation(error)) {
      return { ok: false, error: "already_assigned" };
    }
    throw error;
  }

  await notifyUser({
    userId: chosen.userId,
    type: "shipment.offer",
    titleKey: "delivery.notifications.offer.title",
    bodyKey: "delivery.notifications.offer.body",
    dedupeKey: `shipment:${shipment.id}:offer:${chosen.userId}:${assignmentId}`,
    data: { shipmentNumber: shipment.shipmentNumber },
  });

  logger.info("delivery.match.offered", {
    shipmentId: shipment.id,
    assignmentId,
    courierId: chosen.id,
    ringKm: pick.ringKm,
    distanceKm: chosen.distanceKm,
  });

  return { ok: true, assignmentId };
}

interface EligibleCandidate extends MatchCandidate {
  userId: string;
}

/**
 * Approved, active, online independent drivers whose identity captures are clear and
 * whose service area covers the pickup point. A driver already holding an active
 * assignment anywhere is skipped — "online" alone does not mean "free".
 */
async function findEligibleCandidates(shipment: ShipmentForMatching): Promise<EligibleCandidate[]> {
  const db = getDatabase();

  const couriers = await db.courierProfile.findMany({
    where: {
      status: "APPROVED",
      availability: "ONLINE",
      vendorId: null,
      user: { status: "ACTIVE" },
    },
    orderBy: { legalName: "asc" },
    select: {
      id: true,
      userId: true,
      region: true,
      district: true,
      lastLatitude: true,
      lastLongitude: true,
      lastLocationAt: true,
    },
  });

  const inArea = couriers.filter((courier) =>
    isWithinServiceArea(
      { region: courier.region, district: courier.district },
      { region: shipment.pickupRegion ?? shipment.dropoffRegion },
    ),
  );
  if (inArea.length === 0) return [];

  const ids = inArea.map((courier) => courier.id);
  const now = new Date();
  const [documents, busy] = await Promise.all([
    db.courierDocument.findMany({
      where: { deletedAt: null, courierApplication: { courierId: { in: ids } } },
      select: {
        type: true,
        status: true,
        createdAt: true,
        courierApplication: { select: { courierId: true } },
      },
    }),
    db.shipmentAssignment.findMany({
      where: { courierId: { in: ids }, isActive: true },
      select: { courierId: true },
    }),
  ]);

  const blocked = new Set<string>();
  const byCourier = new Map<
    string,
    {
      type: (typeof documents)[number]["type"];
      status: (typeof documents)[number]["status"];
      createdAt: Date;
    }[]
  >();
  for (const document of documents) {
    if (!document.courierApplication) continue;
    const courierId = document.courierApplication.courierId;
    const rows = byCourier.get(courierId) ?? [];
    rows.push({ type: document.type, status: document.status, createdAt: document.createdAt });
    byCourier.set(courierId, rows);
  }
  for (const [courierId, rows] of byCourier) {
    if (identityBlocksNewAssignments(rows)) blocked.add(courierId);
  }

  const busyCourierIds = new Set(busy.map((row) => row.courierId as string));

  const pickup =
    shipment.pickupLatitude !== null && shipment.pickupLongitude !== null
      ? {
          latitude: Number(shipment.pickupLatitude),
          longitude: Number(shipment.pickupLongitude),
        }
      : null;

  return inArea
    .filter((courier) => !blocked.has(courier.id) && !busyCourierIds.has(courier.id))
    .map((courier) => {
      const located =
        pickup &&
        courier.lastLatitude !== null &&
        courier.lastLongitude !== null &&
        isLocationFresh(courier.lastLocationAt, now)
          ? haversineKm(
              { latitude: Number(courier.lastLatitude), longitude: Number(courier.lastLongitude) },
              pickup,
            )
          : null;
      return {
        id: courier.id,
        userId: courier.userId,
        distanceKm: located,
      };
    });
}

async function announceExhaustion(shipment: ShipmentForMatching, round: number): Promise<void> {
  const db = getDatabase();

  // The seller's panel polls every few seconds while a parcel waits, so an exhausted
  // board would otherwise write one audit row and notice per poll. The round only
  // changes after another driver was actually offered, so the same round is announced once.
  const previous = await db.auditLog.findFirst({
    where: {
      targetType: "shipment",
      targetId: shipment.id,
      action: "SHIPMENT_STATUS_UPDATED",
      metadata: { path: ["reason"], equals: "matching_exhausted" },
    },
    orderBy: { createdAt: "desc" },
    select: { metadata: true },
  });
  const previousRound =
    previous && typeof previous.metadata === "object" && previous.metadata !== null
      ? (previous.metadata as { round?: unknown }).round
      : undefined;
  if (previousRound === round) return;

  await db.$transaction(async (tx) => {
    await auditDelivery(tx, {
      actorId: null,
      action: "SHIPMENT_STATUS_UPDATED",
      targetType: "shipment",
      targetId: shipment.id,
      metadata: { reason: "matching_exhausted", round },
    });
  });

  await notifyUser({
    userId: shipment.vendor.ownerId,
    type: "shipment.no_driver",
    titleKey: "delivery.notifications.noDriver.title",
    bodyKey: "delivery.notifications.noDriver.body",
    dedupeKey: `shipment:${shipment.id}:match-exhausted:${round}`,
    data: { shipmentNumber: shipment.shipmentNumber },
  });

  // The same exhaustion, escalated. A seller can retry from the studio, but only the platform can widen
  // the driver pool, so the round is announced to the active administrators too. `notifyAdmins` addresses
  // each recipient with its own dedupe key, so a sweep that runs again for this round writes nothing.
  await notifyAdmins({
    type: "shipment.no_driver",
    titleKey: "delivery.notifications.noDriver.title",
    bodyKey: "delivery.notifications.noDriver.body",
    dedupeKey: `shipment:${shipment.id}:match-exhausted:admin:${round}`,
    data: { shipmentNumber: shipment.shipmentNumber },
  });

  logger.info("delivery.match.exhausted", { shipmentId: shipment.id, round });
}

/**
 * Expire system offers whose 20 seconds have passed, restore the shipment, and
 * offer the next driver. Manual offers (assignedById set) are left to the flows
 * that created them.
 */
export async function tickMatching(now = new Date()): Promise<{
  expired: number;
  offered: number;
  exhausted: number;
}> {
  const db = getDatabase();

  const due = await db.shipmentAssignment.findMany({
    where: {
      status: "PENDING",
      isActive: true,
      assignedById: null,
      expiresAt: { lt: now },
    },
    select: { id: true, shipmentId: true, courierId: true },
    take: 50,
  });

  let expired = 0;
  let offered = 0;
  let exhausted = 0;

  for (const assignment of due) {
    const result = await db.shipmentAssignment.updateMany({
      where: { id: assignment.id, status: "PENDING", isActive: true },
      data: { status: "EXPIRED", isActive: false },
    });
    if (result.count === 0) continue;
    expired += 1;

    await db.$transaction(async (tx) => {
      await tx.shipment.updateMany({
        where: { id: assignment.shipmentId, status: "ASSIGNED" },
        data: { status: MATCHABLE_STATUS },
      });
      await auditDelivery(tx, {
        actorId: null,
        action: "SHIPMENT_STATUS_UPDATED",
        targetType: "shipment",
        targetId: assignment.shipmentId,
        metadata: {
          reason: "offer_expired",
          assignmentId: assignment.id,
          courierId: assignment.courierId,
        },
      });
    });

    const next = await startMatching(assignment.shipmentId);
    if (next.ok && next.assignmentId) offered += 1;
    if (next.ok && next.exhausted) exhausted += 1;
  }

  return { expired, offered, exhausted };
}

/** One shipment's slice of the sweep, used by the seller's polling panel. */
export async function tickShipmentMatching(shipmentId: string): Promise<void> {
  const db = getDatabase();
  const now = new Date();

  await db.shipmentAssignment.updateMany({
    where: {
      shipmentId,
      status: "PENDING",
      isActive: true,
      assignedById: null,
      expiresAt: { lt: now },
    },
    data: { status: "EXPIRED", isActive: false },
  });

  const shipment = await db.shipment.findUnique({
    where: { id: shipmentId },
    select: { status: true, providerType: true },
  });
  if (!shipment || shipment.providerType !== MATCHABLE_PROVIDER) return;

  // A lapsed offer may have left the shipment on ASSIGNED; put it back before
  // matching, and never disturb a live acceptance.
  if (shipment.status === "ASSIGNED") {
    const active = await db.shipmentAssignment.count({ where: { shipmentId, isActive: true } });
    if (active === 0) {
      await db.shipment.updateMany({
        where: { id: shipmentId, status: "ASSIGNED" },
        data: { status: MATCHABLE_STATUS },
      });
    }
  }

  await startMatching(shipmentId).catch((error: unknown) => {
    logger.error("delivery.match.tick_failed", { shipmentId, error: String(error) });
  });
}

export interface ShipmentMatchingState {
  applicable: boolean;
  state: "waiting" | "searching" | "offered" | "assigned" | "exhausted";
  attempts: number;
  offer: {
    courierName: string;
    expiresAt: string;
    isAutomatic: boolean;
  } | null;
}

export async function getShipmentMatchingState(
  vendorId: string,
  shipmentId: string,
): Promise<ShipmentMatchingState> {
  const db = getDatabase();
  const shipment = await db.shipment.findFirst({
    where: { id: shipmentId, vendorId },
    select: { status: true, providerType: true },
  });
  if (!shipment || shipment.providerType !== MATCHABLE_PROVIDER) {
    return { applicable: false, state: "assigned", attempts: 0, offer: null };
  }

  const [active, attempts] = await Promise.all([
    db.shipmentAssignment.findFirst({
      where: { shipmentId, isActive: true },
      select: {
        status: true,
        assignedById: true,
        expiresAt: true,
        courier: { select: { legalName: true } },
      },
    }),
    db.shipmentAssignment.count({ where: { shipmentId, assignedById: null } }),
  ]);

  const offer = active?.courier
    ? {
        courierName: active.courier.legalName,
        expiresAt: active.expiresAt?.toISOString() ?? "",
        isAutomatic: active.assignedById === null,
      }
    : null;

  if (active?.status === "PENDING") {
    return { applicable: true, state: "offered", attempts, offer };
  }
  if (active) {
    return { applicable: true, state: "assigned", attempts, offer };
  }
  if (shipment.status === MATCHABLE_STATUS) {
    return {
      applicable: true,
      state: attempts > 0 ? "exhausted" : "searching",
      attempts,
      offer: null,
    };
  }
  return {
    applicable: true,
    state: shipment.status === "PENDING" ? "waiting" : "assigned",
    attempts,
    offer: null,
  };
}

class MatchAlreadyAssigned extends Error {}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2002"
  );
}
