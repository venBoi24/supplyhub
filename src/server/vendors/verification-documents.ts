import "server-only";

import type { DeliveryDocumentType } from "@/generated/prisma/enums";
import { IDENTITY_DOCUMENT_MAX_BYTES } from "@/features/delivery/document-rules";
import {
  isUnderReview,
  isVerificationSlotField,
  VERIFICATION_SLOTS,
  type VerificationDocumentLike,
  type VerificationSlotField,
} from "@/features/vendors/verification";
import { logger } from "@/lib/logging/logger";
import { getDatabase } from "@/server/db/client";
import { AUTH_RATE_LIMITS } from "@/server/security/auth-rate-limits";
import { consumeRateLimits } from "@/server/security/rate-limit";
import { getStorage } from "@/server/storage/object-storage";

import { loadOnboardingRow, stepGateFailure, type OnboardingRow } from "./onboarding-row";
import {
  deletePreparedVendorDocument,
  prepareVendorDocument,
  storePreparedVendorDocument,
} from "./documents";

/**
 * One upload at a time, so a seller's progress survives a dropped connection, a phone locking
 * mid-capture, or a log-out on the desktop before the selfie is taken on the phone.
 *
 * This module deliberately owns writes and `features/vendors/queries.ts` owns reads: a draft row
 * is created here and is only ever served back through the private document route, never through
 * a public URL and never from a browser cache.
 */

/** A capture that has not been submitted yet is the seller's own working copy, so it is small. */
export const VERIFICATION_UPLOAD_MAX_BYTES = IDENTITY_DOCUMENT_MAX_BYTES;

const PDF_CONTENT_TYPE = "application/pdf";
const IMAGE_CONTENT_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export type VerificationUploadRejection =
  | "unauthenticated"
  | "unknown_slot"
  | "rate_limited"
  | "no_application"
  | "step_closed"
  | "documents_frozen"
  | "empty_file"
  | "too_large"
  | "invalid"
  | "storage";

export type VerificationUploadOutcome =
  | { ok: true; document: VerificationDocumentLike; replaced: boolean }
  | { ok: false; reason: VerificationUploadRejection; message?: string };

export interface VerificationUploadActor {
  id: string;
}

function slotTypeFor(field: VerificationSlotField): DeliveryDocumentType {
  return VERIFICATION_SLOTS[field].type;
}

/** The camera path is image-only, and a slot that never takes a document may not receive a PDF. */
function contentTypeAllowed(field: VerificationSlotField, contentType: string): boolean {
  const isImage = (IMAGE_CONTENT_TYPES as readonly string[]).includes(contentType);
  if (VERIFICATION_SLOTS[field].imagesOnly) return isImage;
  return isImage || contentType === PDF_CONTENT_TYPE;
}

/**
 * Saves `field`'s capture and supersedes whatever draft was there before. Every other slot is
 * left exactly as it was, which is the whole point of uploading one document at a time: a failed
 * or repeated request can never blank a capture an administrator has not seen yet.
 */
export async function saveVerificationDocument(input: {
  actor: VerificationUploadActor;
  field: string;
  filename: string;
  contentType: string;
  bytes: Uint8Array;
}): Promise<VerificationUploadOutcome> {
  if (!isVerificationSlotField(input.field)) return { ok: false, reason: "unknown_slot" };

  const field = input.field;

  if (input.bytes.byteLength === 0) return { ok: false, reason: "empty_file" };
  if (input.bytes.byteLength > VERIFICATION_UPLOAD_MAX_BYTES) {
    return { ok: false, reason: "too_large" };
  }
  if (!contentTypeAllowed(field, input.contentType)) return { ok: false, reason: "invalid" };

  if (
    !consumeRateLimits([
      {
        key: `verification-upload:${input.actor.id}`,
        rule: AUTH_RATE_LIMITS.verificationUploadByUser,
      },
    ])
  ) {
    return { ok: false, reason: "rate_limited" };
  }

  const row = await loadOnboardingRow(input.actor.id);
  if (!row) return { ok: false, reason: "no_application" };
  if (stepGateFailure("verification", row)) return { ok: false, reason: "step_closed" };
  if (documentsAreFrozen(row)) return { ok: false, reason: "documents_frozen" };

  const prepared = prepareVendorDocument({
    vendorId: row.id,
    type: slotTypeFor(field),
    filename: input.filename,
    bytes: input.bytes,
    contentType: input.contentType,
    maxBytes: VERIFICATION_UPLOAD_MAX_BYTES,
  });

  if (!prepared.ok) return { ok: false, reason: "invalid", message: prepared.error };

  try {
    await storePreparedVendorDocument(prepared.document);
  } catch (error) {
    logger.error("vendor.verification_upload_storage_failed", {
      actorId: input.actor.id,
      field,
      error: String(error),
    });
    return { ok: false, reason: "storage" };
  }

  const database = getDatabase();
  const now = new Date();
  let supersededKey: string | null = null;
  let documentId = "";

  try {
    await database.$transaction(async (transaction) => {
      const previous = await transaction.vendorDocument.findFirst({
        where: { vendorId: row.id, type: slotTypeFor(field), deletedAt: null },
        orderBy: { createdAt: "desc" },
        select: { id: true, storageKey: true, status: true },
      });

      if (previous) {
        await transaction.vendorDocument.update({
          where: { id: previous.id },
          data: { deletedAt: now },
        });
        supersededKey = previous.storageKey;
      }

      const created = await transaction.vendorDocument.create({
        data: {
          vendorId: row.id,
          type: prepared.document.type,
          storageKey: prepared.document.storageKey,
          contentType: prepared.document.contentType,
          byteSize: prepared.document.byteSize,
          contentHash: prepared.document.contentHash,
          status: "PENDING",
          createdAt: now,
          updatedAt: now,
        },
        select: { id: true },
      });

      documentId = created.id;
    });
  } catch (error) {
    await deletePreparedVendorDocument(prepared.document);
    logger.error("vendor.verification_upload_failed", {
      actorId: input.actor.id,
      field,
      error: String(error),
    });
    return { ok: false, reason: "storage" };
  }

  // The superseded bytes are dropped after the row is safely replaced, so a storage failure can
  // never leave the database pointing at an object that no longer exists.
  if (supersededKey) {
    await getStorage()
      .delete(supersededKey)
      .catch((error: unknown) => {
        logger.error("vendor.verification_upload.cleanup_failed", {
          storageKey: supersededKey,
          error: String(error),
        });
      });
  }

  logger.info("vendor.verification_upload_saved", {
    actorId: input.actor.id,
    vendorId: row.id,
    field,
  });

  return {
    ok: true,
    replaced: supersededKey !== null,
    document: {
      id: documentId,
      type: prepared.document.type,
      contentType: prepared.document.contentType,
      byteSize: prepared.document.byteSize,
      status: "PENDING",
      reviewNote: null,
      createdAt: now,
    },
  };
}

/**
 * A submitted set is frozen until an administrator answers it. Letting a seller swap a capture
 * mid-review would mean the images on screen are not the images a decision was made about.
 */
function documentsAreFrozen(row: OnboardingRow): boolean {
  return isUnderReview(row);
}

/**
 * Drops a draft the seller no longer wants. Submitted rows are refused: history an administrator
 * may already have read stays readable, and the submit action is what retires it.
 */
export async function removeVerificationDocument(input: {
  actor: VerificationUploadActor;
  documentId: string;
}): Promise<{ ok: boolean; reason?: VerificationUploadRejection }> {
  const row = await loadOnboardingRow(input.actor.id);
  if (!row) return { ok: false, reason: "no_application" };
  if (stepGateFailure("verification", row)) return { ok: false, reason: "step_closed" };
  if (documentsAreFrozen(row)) return { ok: false, reason: "documents_frozen" };

  const database = getDatabase();
  const document = await database.vendorDocument.findUnique({
    where: { id: input.documentId },
    select: { id: true, vendorId: true, storageKey: true, deletedAt: true, status: true },
  });

  // Ownership is the vendor row's own id, and the row was loaded by the actor's user id, so a
  // document belonging to another shop can never be found by this query.
  if (!document || document.vendorId !== row.id || document.deletedAt) {
    return { ok: false, reason: "unknown_slot" };
  }

  if (document.status !== "PENDING") return { ok: false, reason: "documents_frozen" };

  await database.vendorDocument.update({
    where: { id: document.id },
    data: { deletedAt: new Date() },
  });

  await getStorage()
    .delete(document.storageKey)
    .catch((error: unknown) => {
      logger.error("vendor.verification_document.cleanup_failed", {
        documentId: document.id,
        error: String(error),
      });
    });

  logger.info("vendor.verification_document.removed", {
    actorId: input.actor.id,
    documentId: document.id,
  });

  return { ok: true };
}
