import { NextResponse } from "next/server";

import {
  captureProvenanceAllowed,
  courierVerificationSlotByType,
} from "@/features/delivery/verification-rules";
import { COURIER_DOCUMENT_MAX_BYTES } from "@/features/delivery/document-rules";
import { logger } from "@/lib/logging/logger";
import {
  isCourierHandoffSlot,
  readCourierHandoffWatch,
} from "@/server/delivery/courier-verification-handoff";
import {
  courierStepGateFailure,
  loadCourierOnboardingRow,
} from "@/server/delivery/courier-onboarding-row";
import { uploadDocument } from "@/server/delivery/documents";
import { getSessionActor } from "@/server/auth/session";
import { AUTH_RATE_LIMITS } from "@/server/security/auth-rate-limits";
import { consumeRateLimits } from "@/server/security/rate-limit";
import { isSameOriginWrite } from "@/server/security/request-origin";
import {
  DeliveryDocumentType,
  DocumentCaptureMethod,
  DocumentCaptureSurface,
} from "@/generated/prisma/enums";

/**
 * One courier verification capture per request, from any surface.
 *
 * Everything the browser declares is re-checked server-side: the slot is one of the seven the rules
 * module knows, the application is the caller's own and still a draft, the step gate is the same one
 * the pages run, the provenance pair is legal for that slot (a selfie is live-camera-only from a
 * phone surface), and a handoff-surface upload additionally proves its link was redeemed, not
 * cancelled, and has not expired. The bytes themselves go through the shared magic-byte, size and
 * extension rules inside `uploadDocument`, so a renamed executable never becomes a document row.
 */

const NO_STORE = { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" } as const;

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

const UPLOAD_ERROR_STATUS: Record<string, number> = {
  file_too_large: 413,
  empty_file: 422,
  invalid_content_type: 422,
  invalid_file_extension: 422,
  invalid_file_signature: 422,
};

function enumValue<T extends string>(values: Record<string, T>, value: string): T | null {
  return Object.values(values).includes(value as T) ? (value as T) : null;
}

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
  if (typeof slot !== "string" || !isCourierHandoffSlot(slot)) {
    return json({ ok: false, reason: "unknown_slot" }, 400);
  }

  const captureMethod = enumValue(DocumentCaptureMethod, String(form.get("captureMethod") ?? ""));
  const captureSurface = enumValue(
    DocumentCaptureSurface,
    String(form.get("captureSurface") ?? ""),
  );
  if (!captureMethod || !captureSurface) {
    return json({ ok: false, reason: "bad_provenance" }, 400);
  }

  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return json({ ok: false, reason: "empty_file" }, 422);
  }

  // Checked before the bytes are read into memory; the real per-kind cap runs inside the store step.
  if (file.size > COURIER_DOCUMENT_MAX_BYTES) {
    return json({ ok: false, reason: "too_large" }, 413);
  }

  if (
    !consumeRateLimits([
      {
        key: `courier-verification-upload:${actor.id}`,
        rule: AUTH_RATE_LIMITS.courierVerificationUploadByUser,
      },
    ])
  ) {
    return json({ ok: false, reason: "rate_limited" }, 429);
  }

  const type = enumValue(DeliveryDocumentType, slot);
  const slotRule = type ? courierVerificationSlotByType(type) : null;
  if (!type || !slotRule) return json({ ok: false, reason: "unknown_slot" }, 400);

  // A gallery PDF must never stand in for a live face, whatever the form claims.
  if (!slotRule.acceptsPdf && file.type === "application/pdf") {
    return json({ ok: false, reason: "bad_provenance" }, 422);
  }
  if (!captureProvenanceAllowed({ type, captureMethod, captureSurface })) {
    return json({ ok: false, reason: "bad_provenance" }, 422);
  }

  let row: Awaited<ReturnType<typeof loadCourierOnboardingRow>>;
  try {
    row = await loadCourierOnboardingRow(actor.id);
  } catch (error) {
    logger.error("delivery.courier_verification_row_error", {
      actorId: actor.id,
      error: String(error),
    });
    return json({ ok: false, reason: "storage" }, 500);
  }

  if (!row || !row.applicationId) return json({ ok: false, reason: "no_application" }, 404);
  if (row.profileStatus === "SUSPENDED") return json({ ok: false, reason: "suspended" }, 409);
  if (row.applicationStatus !== "DRAFT")
    return json({ ok: false, reason: "documents_frozen" }, 409);
  if (courierStepGateFailure("verification", row)) {
    return json({ ok: false, reason: "step_closed" }, 409);
  }

  // A phone claiming the handoff surface has to show for it: the same courier's link for this very
  // slot, redeemed by a session, still live. A desktop cannot fake its way into `MOBILE_HANDOFF`.
  if (captureSurface === "MOBILE_HANDOFF") {
    const watch = await readCourierHandoffWatch(actor.id, slot);
    if (!watch || !watch.redeemed || watch.cancelled || watch.expired) {
      return json({ ok: false, reason: "handoff_closed" }, 409);
    }
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  let outcome: Awaited<ReturnType<typeof uploadDocument>>;
  try {
    outcome = await uploadDocument({
      ownerId: { courierApplicationId: row.applicationId },
      type,
      filename: file.name,
      bytes,
      contentType: file.type,
      capturedById: actor.id,
      captureMethod,
      captureSurface,
    });
  } catch (error) {
    logger.error("delivery.courier_verification_upload_error", {
      actorId: actor.id,
      error: String(error),
    });
    return json({ ok: false, reason: "storage" }, 500);
  }

  if (!outcome.ok) {
    const reason = outcome.error ?? "storage";
    return json({ ok: false, reason }, UPLOAD_ERROR_STATUS[reason] ?? 422);
  }

  return json({
    ok: true,
    slot,
    document: {
      id: outcome.documentId,
      type,
      contentType: file.type,
      byteSize: file.size,
      previewUrl: `/api/delivery/documents/${outcome.documentId}`,
    },
  });
}
