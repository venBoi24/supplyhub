import { unstable_rethrow } from "next/navigation";
import { NextResponse } from "next/server";

import {
  authSessionClientTiming,
  evaluateAuthSessionLiveness,
} from "@/features/auth/session-policy";
import { logger } from "@/lib/logging/logger";
import { readAuthSession } from "@/server/auth/auth-sessions";
import { getCurrentAuthSession } from "@/server/auth/session";

const NO_STORE = "private, no-store, max-age=0, must-revalidate";

function json(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": NO_STORE, Pragma: "no-cache" },
  });
}

/**
 * Reports the server-authoritative idle deadlines without renewing them.
 *
 * This endpoint is a read: opening a tab, background polling, or reconnecting after a wake-up
 * must never extend a session. Only `POST /api/auth/session/activity` from a genuine interaction
 * moves the idle deadline.
 */
export async function GET() {
  try {
    const current = await getCurrentAuthSession();

    if (!current.sessionId || !current.actor) {
      return json({ authenticated: false, pending: Boolean(current.pending) });
    }

    const session = await readAuthSession(current.sessionId);
    if (!session || session.revokedAt || session.userId !== current.actor.id) {
      return json({ authenticated: false });
    }

    const nowMs = Date.now();
    const liveness = evaluateAuthSessionLiveness({
      revokedAt: session.revokedAt,
      sessionVersionAtIssue: session.sessionVersionAtIssue,
      sessionVersion: session.sessionVersionAtIssue,
      absoluteExpiresAt: session.absoluteExpiresAt,
      idleExpiresAt: session.idleExpiresAt,
      pending: false,
      nowMs,
    });

    if (!liveness.live) {
      return json({ authenticated: false, reason: liveness.reason });
    }

    return json({
      authenticated: true,
      phase: liveness.phase,
      timing: authSessionClientTiming(session.idleExpiresAt, nowMs),
    });
  } catch (error: unknown) {
    unstable_rethrow(error);
    logger.error("auth.session_status_failed", { error: String(error) });
    return json({ ok: false, reason: "status_unavailable" }, 503);
  }
}
