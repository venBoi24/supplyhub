import { NextResponse } from "next/server";

import { logger } from "@/lib/logging/logger";
import { getSessionActor } from "@/server/auth/session";
import { getDatabase } from "@/server/db/client";
import { getShipmentMatchingState, tickShipmentMatching } from "@/server/delivery/matching";

/**
 * The seller's matching panel poll. It advances this one shipment (exit a lapsed
 * offer, offer the next driver) and answers with display state only — no addresses,
 * no phone numbers. Ownership is checked against the shipment row, never the query.
 */

const NO_STORE = {
  "Cache-Control": "private, no-store, max-age=0",
  Vary: "Cookie",
} as const;

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ shipmentId: string }> },
) {
  const actor = await getSessionActor();
  if (!actor) return json({ ok: false, reason: "unauthenticated" }, 401);

  const { shipmentId } = await params;
  const shipment = await getDatabase().shipment.findUnique({
    where: { id: shipmentId },
    select: { vendorId: true },
  });
  if (!shipment) return json({ ok: false, reason: "not_found" }, 404);

  const allowed =
    actor.role === "ADMIN" || (actor.role === "VENDOR" && actor.vendor?.id === shipment.vendorId);
  if (!allowed) return json({ ok: false, reason: "forbidden" }, 403);

  try {
    await tickShipmentMatching(shipmentId);
    const state = await getShipmentMatchingState(shipment.vendorId, shipmentId);
    return json({
      ok: true,
      ...state,
      signature: `${state.state}:${state.offer?.expiresAt ?? ""}:${state.attempts}`,
    });
  } catch (error) {
    logger.error("delivery.match.state_route_failed", {
      shipmentId,
      actorId: actor.id,
      error: String(error),
    });
    return json({ ok: false, reason: "storage" }, 500);
  }
}
