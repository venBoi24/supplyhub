import { NextResponse } from "next/server";

import {
  isCourierHandoffSlot,
  readCourierHandoffWatch,
} from "@/server/delivery/courier-verification-handoff";
import { logger } from "@/lib/logging/logger";
import { getSessionActor } from "@/server/auth/session";
import { AUTH_RATE_LIMITS } from "@/server/security/auth-rate-limits";
import { consumeRateLimits } from "@/server/security/rate-limit";

/**
 * What a desktop waiting on its own phone should see for one slot, right now.
 *
 * The phone writes the capture through the upload route; the desktop has no way to be told about it,
 * so the panel polls this endpoint on a timer. The answer is state only — no file bytes, no storage
 * keys — because a poll runs far more often than a render and must leak less when it is wrong, and
 * every row is scoped to the caller's own courier file.
 */

const NO_STORE = {
  "Cache-Control": "private, no-store, max-age=0",
  Vary: "Cookie",
} as const;

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

export async function GET(request: Request) {
  const actor = await getSessionActor();
  if (!actor) return json({ ok: false, reason: "unauthenticated" }, 401);

  const slot = new URL(request.url).searchParams.get("slot");
  if (!slot || !isCourierHandoffSlot(slot)) return json({ ok: false, reason: "bad_slot" }, 400);

  // The panel's own polling pace is bounded by `decideHandoffWatchTick`; this ceiling only trips
  // when something other than a desktop panel is asking.
  if (
    !consumeRateLimits([
      {
        key: `courier-handoff-watch:${actor.id}`,
        rule: AUTH_RATE_LIMITS.courierVerificationHandoffWatchByUser,
      },
    ])
  ) {
    return json({ ok: false, reason: "rate_limited" }, 429);
  }

  let state: Awaited<ReturnType<typeof readCourierHandoffWatch>>;
  try {
    state = await readCourierHandoffWatch(actor.id, slot);
  } catch (error) {
    logger.error("delivery.courier_handoff_watch_error", {
      actorId: actor.id,
      error: String(error),
    });
    // A failed read is not "nothing happened": the poll has to be able to tell those apart.
    return json({ ok: false, reason: "storage" }, 500);
  }

  if (!state) return json({ ok: false, reason: "no_application" }, 404);

  return json({ ok: true, ...state });
}
