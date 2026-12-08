import { NextResponse } from "next/server";
import { z } from "zod";

import { logger } from "@/lib/logging/logger";
import { getSessionActor } from "@/server/auth/session";
import { removeVerificationDocument } from "@/server/vendors/verification-documents";
import { isSameOriginWrite } from "@/server/security/request-origin";

/**
 * Drops one unsent capture. The id is looked up against the caller's own vendor row, so removing
 * another shop's document is not a thing this route can be asked to do, and a capture that has
 * already been submitted is refused — an administrator may have read it.
 */

const NO_STORE = { "Cache-Control": "private, no-store" } as const;
const paramsSchema = z.object({ documentId: z.string().uuid() });

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ documentId: string }> },
) {
  const actor = await getSessionActor();

  if (!actor) return json({ ok: false, reason: "unauthenticated" }, 401);
  if (!isSameOriginWrite(request)) return json({ ok: false, reason: "cross-origin" }, 403);

  const parsed = paramsSchema.safeParse(await params);
  if (!parsed.success) return json({ ok: false, reason: "unknown_slot" }, 400);

  const outcome = await removeVerificationDocument({
    actor: { id: actor.id },
    documentId: parsed.data.documentId,
  }).catch((error: unknown) => {
    logger.error("vendor.verification_document_error", {
      actorId: actor.id,
      error: String(error),
    });
    return { ok: false, reason: "storage" } as const;
  });

  if (!outcome.ok) {
    const status =
      outcome.reason === "documents_frozen" || outcome.reason === "step_closed"
        ? 409
        : outcome.reason === "storage"
          ? 500
          : 404;
    return json({ ok: false, reason: outcome.reason }, status);
  }

  return json({ ok: true });
}
