import { NextResponse } from "next/server";

import { courierHandoffCaptureUrl } from "@/features/delivery/verification-rules";
import { logger } from "@/lib/logging/logger";
import {
  cancelCourierHandoff,
  isCourierHandoffSlot,
  issueCourierHandoff,
} from "@/server/delivery/courier-verification-handoff";
import { getSessionActor } from "@/server/auth/session";
import { AUTH_RATE_LIMITS } from "@/server/security/auth-rate-limits";
import { consumeRateLimits } from "@/server/security/rate-limit";
import { isSameOriginWrite, scannableOrigin } from "@/server/security/request-origin";
import { qrMatrix, qrPathData } from "@/lib/security/qr";

/**
 * The courier's desktop asks this route for a phone-capture link, one slot at a time.
 *
 * A route rather than a server action for the same reasons as the seller's: the panel polls, the
 * QR geometry must come back as data, and the mint is a credential-shaped write that deserves the
 * same-origin gate. The token here is NOT a login — it only opens one capture screen for its
 * courier after they sign in on the phone.
 */

const NO_STORE = {
  "Cache-Control": "private, no-store, max-age=0",
  Vary: "Cookie",
} as const;

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

const ISSUE_STATUS: Record<string, number> = {
  no_application: 404,
  suspended: 409,
  step_closed: 409,
  rate_limited: 429,
  bad_slot: 400,
};

export async function POST(request: Request) {
  const actor = await getSessionActor();
  if (!actor) return json({ ok: false, reason: "unauthenticated" }, 401);

  // A cookie-authenticated write from a page that is not this one must not mint codes.
  if (!isSameOriginWrite(request)) return json({ ok: false, reason: "cross-origin" }, 403);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, reason: "malformed" }, 400);
  }

  const envelope = body as { slot?: unknown; surface?: unknown };
  const slot = typeof envelope.slot === "string" ? envelope.slot : "";

  if (!isCourierHandoffSlot(slot)) return json({ ok: false, reason: "bad_slot" }, 400);
  if (envelope.surface !== undefined && envelope.surface !== "DESKTOP") {
    return json({ ok: false, reason: "bad_surface" }, 400);
  }

  let issued: Awaited<ReturnType<typeof issueCourierHandoff>>;
  try {
    issued = await issueCourierHandoff(actor.id, slot);
  } catch (error) {
    logger.error("delivery.courier_handoff_error", {
      actorId: actor.id,
      code: error instanceof Error ? error.name : "unknown",
    });
    return json({ ok: false, reason: "unavailable" }, 500);
  }

  if (!issued.ok) {
    return json({ ok: false, reason: issued.reason }, ISSUE_STATUS[issued.reason] ?? 400);
  }

  // Whichever address the QR carries, it is one the phone can actually reach — never whatever the
  // request claimed, and never a loopback name a phone would resolve to itself.
  const origin = scannableOrigin({ headers: request.headers });
  if (!origin) {
    logger.error("delivery.courier_handoff_unavailable", {
      actorId: actor.id,
      code: "no_scannable_origin",
    });
    return json({ ok: false, reason: "unavailable" }, 503);
  }

  const captureUrl = courierHandoffCaptureUrl(origin, issued.token);
  const { viewBox, darkPath } = qrPathData(qrMatrix(captureUrl));

  return json({
    ok: true,
    slot: issued.slot,
    token: issued.token,
    expiresAt: issued.expiresAt.toISOString(),
    captureUrl,
    qr: { viewBox, darkPath },
  });
}

/** Retires a still-waiting link. A code a phone already claimed cannot be pulled back. */
export async function DELETE(request: Request) {
  const actor = await getSessionActor();
  if (!actor) return json({ ok: false, reason: "unauthenticated" }, 401);
  if (!isSameOriginWrite(request)) return json({ ok: false, reason: "cross-origin" }, 403);

  const slot =
    new URL(request.url).searchParams.get("slot") ??
    (await (async () => {
      try {
        const body = (await request.json()) as { slot?: unknown };
        return typeof body.slot === "string" ? body.slot : null;
      } catch {
        return null;
      }
    })());

  if (!slot || !isCourierHandoffSlot(slot)) return json({ ok: false, reason: "bad_slot" }, 400);

  if (
    !consumeRateLimits([
      {
        key: `courier-handoff-cancel:${actor.id}`,
        rule: AUTH_RATE_LIMITS.courierVerificationHandoffCancelByUser,
      },
    ])
  ) {
    return json({ ok: false, reason: "rate_limited" }, 429);
  }

  const cancelled = await cancelCourierHandoff({ actorId: actor.id, slot }).catch(
    (error: unknown) => {
      logger.error("delivery.courier_handoff_cancel_error", {
        actorId: actor.id,
        error: String(error),
      });
      return { ok: false };
    },
  );

  return json({ ok: cancelled.ok });
}
