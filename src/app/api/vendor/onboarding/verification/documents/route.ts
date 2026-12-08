import { NextResponse } from "next/server";

import { isVerificationSlotField } from "@/features/vendors/verification";
import { logger } from "@/lib/logging/logger";
import { getSessionActor } from "@/server/auth/session";
import {
  saveVerificationDocument,
  type VerificationUploadOutcome,
} from "@/server/vendors/verification-documents";
import { isSameOriginWrite } from "@/server/security/request-origin";

/**
 * The seller's verification uploads, one document per request.
 *
 * A route rather than a server action for the same reason the onboarding draft is one: the
 * browser has to be able to report progress and retry a single capture, and a face photo taken a
 * minute ago must already be safe on the server before the seller walks away from the desktop to
 * pick up their phone. Submitting the set for review stays a server action.
 *
 * Authorization lives here and inside `saveVerificationDocument`: the session actor, the vendor
 * row loaded from that actor's own user id, the same step gate the forms run, and an upload that
 * can only ever create a document row. No status column, no timestamp and no other seller's id is
 * reachable from a request body.
 */

const NO_STORE = { "Cache-Control": "private, no-store" } as const;
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

const REJECTION_STATUS: Record<string, number> = {
  unauthenticated: 401,
  unknown_slot: 400,
  invalid: 422,
  empty_file: 422,
  too_large: 413,
  rate_limited: 429,
  no_application: 404,
  step_closed: 409,
  documents_frozen: 409,
  storage: 500,
};

export async function POST(request: Request) {
  const actor = await getSessionActor();

  if (!actor) return json({ ok: false, reason: "unauthenticated" }, 401);

  // A cookie-authenticated write from a page that is not this one is not an upload.
  if (!isSameOriginWrite(request)) return json({ ok: false, reason: "cross-origin" }, 403);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return json({ ok: false, reason: "malformed" }, 400);
  }

  const slot = form.get("slot");
  const file = form.get("file");

  if (typeof slot !== "string" || !isVerificationSlotField(slot)) {
    return json({ ok: false, reason: "unknown_slot" }, 400);
  }

  if (!(file instanceof File) || file.size === 0) {
    return json({ ok: false, reason: "empty_file" }, 422);
  }

  // Checked before the bytes are read into memory: the per-slot cap runs on the real length, this
  // one only exists so a hostile body cannot make the server allocate first.
  if (file.size > MAX_UPLOAD_BYTES) {
    return json({ ok: false, reason: "too_large" }, 413);
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const outcome = await saveVerificationDocument({
    actor: { id: actor.id },
    field: slot,
    filename: file.name,
    contentType: file.type,
    bytes,
  }).catch((error: unknown): VerificationUploadOutcome => {
    logger.error("vendor.verification_upload_error", { actorId: actor.id, error: String(error) });
    return { ok: false, reason: "storage" };
  });

  if (!outcome.ok) {
    return json(
      { ok: false, reason: outcome.reason, ...(outcome.message ? { detail: outcome.message } : {}) },
      REJECTION_STATUS[outcome.reason] ?? 400,
    );
  }

  return json({
    ok: true,
    slot,
    replaced: outcome.replaced,
    document: {
      id: outcome.document.id,
      type: outcome.document.type,
      contentType: outcome.document.contentType,
      byteSize: outcome.document.byteSize,
      previewUrl: `/api/vendor/documents/${outcome.document.id}`,
    },
  });
}
