import { NextResponse } from "next/server";
import { z } from "zod";

import { getServerI18n } from "@/i18n/server";
import { logger } from "@/lib/logging/logger";
import { getSessionActor } from "@/server/auth/session";
import { applyOnboardingDraft, type DraftOutcome } from "@/server/vendors/drafts";
import { AUTH_RATE_LIMITS } from "@/server/security/auth-rate-limits";
import { consumeRateLimits } from "@/server/security/rate-limit";
import { isSameOriginWrite } from "@/server/security/request-origin";

/** A draft body is a handful of text fields; anything larger is not a seller typing. */
const DRAFT_BODY_MAX_BYTES = 32 * 1024;

const bodySchema = z.object({
  step: z.enum(["company", "shop"]),
  values: z.record(z.string(), z.unknown()),
});

const NO_STORE = { "Cache-Control": "private, no-store" } as const;

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

function rejected(outcome: Extract<DraftOutcome, { ok: false }>) {
  if (outcome.reason === "invalid") {
    return json({ ok: false, reason: outcome.reason, fieldErrors: outcome.fieldErrors }, 422);
  }
  if (outcome.reason === "step-closed") {
    return json({ ok: false, reason: outcome.reason }, 409);
  }
  return json({ ok: false, reason: outcome.reason }, 404);
}

/**
 * The only writer for onboarding drafts, and deliberately a route rather than a server action: an
 * auto-save has to survive the page going away, so the browser fires it with `keepalive` on
 * `visibilitychange`, and a plain `fetch` is the one transport that can promise that.
 *
 * Everything that decides access lives behind this handler — the session actor, the row looked up
 * by that actor's own id, the same step gate the forms run, the draft schema, and an ownership
 * predicate repeated inside the update. A step timestamp or a status column is never in reach
 * here, so no amount of typing can complete or advance onboarding.
 */
export async function POST(request: Request) {
  const actor = await getSessionActor();

  if (!actor) return json({ ok: false, reason: "unauthenticated" }, 401);

  // A cookie-authenticated write needs a same-origin check. Every browser sends `Origin` on a POST
  // and `Sec-Fetch-Site` on a fetch, so a request carrying neither is not this form — and a
  // same-site `curl` with a stolen cookie is exactly what that rejects.
  if (!isSameOriginWrite(request)) {
    return json({ ok: false, reason: "cross-origin" }, 403);
  }

  const raw = await request.text();
  if (raw.length === 0 || raw.length > DRAFT_BODY_MAX_BYTES) {
    return json({ ok: false, reason: "payload_too_large" }, 413);
  }

  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return json({ ok: false, reason: "malformed" }, 400);
  }

  const parsed = bodySchema.safeParse(payload);
  if (!parsed.success) return json({ ok: false, reason: "malformed" }, 400);

  if (
    !consumeRateLimits([
      { key: `onboarding-draft:${actor.id}`, rule: AUTH_RATE_LIMITS.onboardingDraftByUser },
    ])
  ) {
    return json({ ok: false, reason: "rate_limited" }, 429);
  }

  const { t } = await getServerI18n();
  const outcome = await applyOnboardingDraft({
    actorId: actor.id,
    step: parsed.data.step,
    values: parsed.data.values,
    t,
  }).catch((error: unknown) => {
    logger.error("vendor.onboarding_draft_failed", { actorId: actor.id, error: String(error) });
    return null;
  });

  if (!outcome) return json({ ok: false, reason: "storage" }, 500);
  return outcome.ok ? json({ ok: true, savedAt: outcome.savedAt }) : rejected(outcome);
}
