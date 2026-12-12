import { NextResponse } from "next/server";

import { logger } from "@/lib/logging/logger";
import {
  isCourierHandoffSlot,
  markCourierHandoffCaptureStarted,
} from "@/server/delivery/courier-verification-handoff";
import { getSessionActor } from "@/server/auth/session";
import { AUTH_RATE_LIMITS } from "@/server/security/auth-rate-limits";
import { consumeRateLimits } from "@/server/security/rate-limit";
import { isSameOriginWrite } from "@/server/security/request-origin";
import {
  handoffIsWellFormed,
  hashVerificationHandoffToken,
} from "@/server/vendors/verification-handoff";

/**
 * The phone's way of saying "the courier opened it — the camera is up".
 *
 * The desktop panel cannot learn the difference between an unscanned QR and a phone that is mid-
 * capture from document rows alone, so the handoff page marks its link started as soon as the
 * camera surface opens. The marker only lands on a link this same courier minted, redeemed with
 * their own signed-in session, and that is still live; the raw token never reaches a log and is
 * only ever used, hashed, as the rate-limit key.
 */

const NO_STORE = {
  "Cache-Control": "private, no-store, max-age=0",
  Vary: "Cookie",
} as const;

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

export async function POST(request: Request) {
  const actor = await getSessionActor();
  if (!actor) return json({ ok: false, reason: "unauthenticated" }, 401);
  if (!isSameOriginWrite(request)) return json({ ok: false, reason: "cross-origin" }, 403);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, reason: "malformed" }, 400);
  }

  const envelope = body as { slot?: unknown; token?: unknown };
  const slot = typeof envelope.slot === "string" ? envelope.slot : "";
  const token = typeof envelope.token === "string" ? envelope.token : "";

  if (!isCourierHandoffSlot(slot)) return json({ ok: false, reason: "bad_slot" }, 400);
  if (!handoffIsWellFormed(token)) return json({ ok: false, reason: "bad_token" }, 400);

  const tokenHash = hashVerificationHandoffToken(token);

  if (
    !consumeRateLimits([
      {
        key: `courier-handoff-beat:${tokenHash}`,
        rule: AUTH_RATE_LIMITS.courierVerificationHandoffBeatByToken,
      },
    ])
  ) {
    return json({ ok: false, reason: "rate_limited" }, 429);
  }

  let beat: Awaited<ReturnType<typeof markCourierHandoffCaptureStarted>>;
  try {
    beat = await markCourierHandoffCaptureStarted({ actorId: actor.id, slot, tokenHash });
  } catch (error) {
    logger.error("delivery.courier_handoff_beat_error", {
      actorId: actor.id,
      error: String(error),
    });
    return json({ ok: false, reason: "storage" }, 500);
  }

  if (!beat.ok) return json({ ok: false, reason: "no_handoff" }, 404);

  return json({ ok: true, already: beat.already });
}
