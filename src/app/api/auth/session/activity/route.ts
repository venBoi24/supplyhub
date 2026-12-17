import { NextResponse } from "next/server";
import { z } from "zod";

import { authSessionClientTiming } from "@/features/auth/session-policy";
import { logger } from "@/lib/logging/logger";
import { renewAuthSession } from "@/server/auth/auth-sessions";
import { getCurrentAuthSession } from "@/server/auth/session";
import { isSameOriginWrite } from "@/server/security/request-origin";

const NO_STORE = "private, no-store, max-age=0, must-revalidate";

const activitySchema = z
  .object({
    event: z.literal("activity").optional(),
  })
  .strict();

function json(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": NO_STORE, Pragma: "no-cache" },
  });
}

async function readPayload(request: Request): Promise<unknown> {
  const text = await request.text();
  if (!text.trim()) return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/**
 * Renews the idle deadline for this session after a trusted client interaction.
 *
 * Only the exact session behind the request cookie is touched; a revoked, expired, or
 * version-mismatched session is refused. Verification happens against the database every time,
 * so a browser clock or a forged request cannot extend a session past its server deadline.
 */
export async function POST(request: Request) {
  if (!isSameOriginWrite(request)) {
    return json({ ok: false, reason: "cross_origin" }, 403);
  }

  const parsed = activitySchema.safeParse(await readPayload(request));
  if (!parsed.success) {
    return json({ ok: false, reason: "invalid_request" }, 400);
  }

  try {
    const current = await getCurrentAuthSession();
    if (!current.sessionId || !current.actor || current.pending) {
      return json({ ok: false, reason: "unauthenticated", authenticated: false }, 401);
    }

    const now = new Date();
    const renewed = await renewAuthSession({
      sessionId: current.sessionId,
      userId: current.actor.id,
      now,
    });

    if (!renewed.ok) {
      return json({ ok: false, reason: renewed.reason, authenticated: false }, 401);
    }

    return json({
      ok: true,
      timing: authSessionClientTiming(renewed.session.idleExpiresAt, now.getTime()),
    });
  } catch (error: unknown) {
    logger.error("auth.session_activity_failed", { error: String(error) });
    return json({ ok: false, reason: "activity_unavailable" }, 503);
  }
}
