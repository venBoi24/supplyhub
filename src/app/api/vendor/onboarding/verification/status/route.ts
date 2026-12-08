import { NextResponse } from "next/server";

import { logger } from "@/lib/logging/logger";
import { getSessionActor } from "@/server/auth/session";
import {
  readVerificationWatch,
  type VerificationWatchState,
} from "@/server/vendors/verification-watch";

/**
 * What a desktop waiting on its own phone should see right now.
 *
 * The phone writes the selfie through the upload route; the desktop has no way to be told about it,
 * and asking the seller to refresh a page they have been staring at for two minutes is asking them
 * to do the work of a machine. So the state stays on the server — one document row, one handoff row,
 * the shop's own two status columns — and the page asks this route every few seconds.
 *
 * Two decisions shaped the response. It carries no bytes and no storage keys, only whether a capture
 * exists, because a poll runs far more often than a page render and must leak less when it is wrong.
 * And it is `no-store`: a cached answer would be the one failure mode this whole feature exists to
 * avoid — a screen that reports the selfie arrived after the seller already took it, or never.
 *
 * A cross-origin page cannot read this body: the reply is only ever visible to the session that
 * asked for it, and `readVerificationWatch` scopes every row to the caller's own shop.
 */

const NO_STORE = {
  "Cache-Control": "private, no-store, max-age=0",
  Vary: "Cookie",
} as const;

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

export async function GET() {
  const actor = await getSessionActor();

  if (!actor) return json({ ok: false, reason: "unauthenticated" }, 401);

  let state: VerificationWatchState | null;
  try {
    state = await readVerificationWatch(actor.id);
  } catch (error: unknown) {
    logger.error("vendor.verification_watch_error", { actorId: actor.id, error: String(error) });
    // A failed read is not a shop with nothing to show: the poll has to be able to tell the
    // difference, and the caller treats any non-ok reply as "no answer this time" and tries again.
    return json({ ok: false, reason: "storage" }, 500);
  }

  if (!state) return json({ ok: false, reason: "no_application" }, 404);

  return json({ ok: true, ...state });
}
