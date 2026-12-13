import { NextResponse } from "next/server";

import { logger } from "@/lib/logging/logger";
import { getSessionActor } from "@/server/auth/session";
import { tickMatching } from "@/server/delivery/matching";

/**
 * Opens the next sequential offer for any system offer whose 20 seconds have run out.
 * Signed-in dashboards call this while they are open (the courier heartbeat and the
 * seller's matching panel), so advancement never depends on a browser countdown
 * being accurate — the sweep re-reads the database clock.
 */

const NO_STORE = {
  "Cache-Control": "private, no-store, max-age=0",
  Vary: "Cookie",
} as const;

export async function POST() {
  const actor = await getSessionActor();
  if (!actor) {
    return NextResponse.json(
      { ok: false, reason: "unauthenticated" },
      { status: 401, headers: NO_STORE },
    );
  }
  if (!["COURIER", "VENDOR", "ADMIN"].includes(actor.role)) {
    return NextResponse.json(
      { ok: false, reason: "forbidden" },
      { status: 403, headers: NO_STORE },
    );
  }

  try {
    const result = await tickMatching();
    return NextResponse.json({ ok: true, ...result }, { headers: NO_STORE });
  } catch (error) {
    logger.error("delivery.match.tick_route_failed", { actorId: actor.id, error: String(error) });
    return NextResponse.json({ ok: false, reason: "storage" }, { status: 500, headers: NO_STORE });
  }
}
