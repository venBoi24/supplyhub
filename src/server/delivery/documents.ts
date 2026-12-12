import "server-only";

import crypto from "node:crypto";

import type {
  DeliveryDocumentType,
  DocumentCaptureMethod,
  DocumentCaptureSurface,
} from "@/generated/prisma/enums";
import { getDatabase } from "@/server/db/client";
import { getStorage } from "@/server/storage/object-storage";
import { logger } from "@/lib/logging/logger";
import { auditDelivery } from "@/server/delivery/audit";
import { notifyUser } from "@/server/delivery/notifications";
import {
  COURIER_DOCUMENT_MAX_BYTES,
  documentExtensionFor,
  documentFilenameMatchesContentType,
  validateDocumentBytes,
  type DocumentValidationError,
} from "@/features/delivery/document-rules";

export interface UploadDocumentInput {
  ownerId: { courierApplicationId?: string; companyId?: string };
  type: DeliveryDocumentType;
  filename: string;
  bytes: Uint8Array;
  contentType: string;
  capturedById: string;
  /** Where the capture physically came from, so the Admin panel can show provenance. */
  captureMethod?: DocumentCaptureMethod | null;
  captureSurface?: DocumentCaptureSurface | null;
}

export interface PreparedCourierDocument {
  type: DeliveryDocumentType;
  storageKey: string;
  contentType: string;
  byteSize: number;
  contentHash: string;
  bytes: Uint8Array;
}

export type PrepareCourierDocumentResult =
  { ok: true; document: PreparedCourierDocument } | { ok: false; error: DocumentValidationError };

/**
 * Validate and address a private document without touching storage. Sign-up
 * uses this so every file is checked before any bytes are written.
 */
export function prepareCourierDocument(input: {
  ownerSegment: string;
  type: DeliveryDocumentType;
  filename?: string;
  bytes: Uint8Array;
  contentType: string;
  maxBytes?: number;
}): PrepareCourierDocumentResult {
  if (input.filename && !documentFilenameMatchesContentType(input.filename, input.contentType)) {
    return { ok: false, error: "invalid_file_extension" };
  }

  const error = validateDocumentBytes(
    input.bytes,
    input.contentType,
    input.maxBytes ?? COURIER_DOCUMENT_MAX_BYTES,
  );
  if (error) return { ok: false, error };

  const extension = documentExtensionFor(input.contentType);
  if (!extension) return { ok: false, error: "invalid_content_type" };

  const documentId = crypto.randomUUID();
  const storageKey = `courier-documents/${input.ownerSegment}/${documentId}.${extension}`;

  return {
    ok: true,
    document: {
      type: input.type,
      storageKey,
      contentType: input.contentType,
      byteSize: input.bytes.byteLength,
      contentHash: crypto.createHash("sha256").update(input.bytes).digest("hex"),
      bytes: input.bytes,
    },
  };
}

export async function storePreparedCourierDocument(
  document: PreparedCourierDocument,
): Promise<void> {
  await getStorage().put(document.storageKey, document.bytes, document.contentType);
}

export async function deletePreparedCourierDocument(
  document: PreparedCourierDocument,
): Promise<void> {
  try {
    await getStorage().delete(document.storageKey);
  } catch (error) {
    logger.error("delivery.document.cleanup_failed", {
      storageKey: document.storageKey,
      error: String(error),
    });
  }
}

export async function uploadDocument(
  input: UploadDocumentInput,
): Promise<{ ok: boolean; documentId?: string; error?: string }> {
  const db = getDatabase();

  const ownerSegment = input.ownerId.courierApplicationId ?? input.ownerId.companyId ?? "unknown";
  const prepared = prepareCourierDocument({
    ownerSegment,
    type: input.type,
    filename: input.filename,
    bytes: input.bytes,
    contentType: input.contentType,
  });
  if (!prepared.ok) return { ok: false, error: prepared.error };

  const { document } = prepared;
  await storePreparedCourierDocument(document);

  let created: { id: string };
  try {
    created = await db.$transaction(async (tx) => {
      const row = await tx.courierDocument.create({
        data: {
          courierApplicationId: input.ownerId.courierApplicationId ?? null,
          companyId: input.ownerId.companyId ?? null,
          type: document.type,
          captureMethod: input.captureMethod ?? null,
          captureSurface: input.captureSurface ?? null,
          storageKey: document.storageKey,
          contentType: document.contentType,
          byteSize: document.byteSize,
          contentHash: document.contentHash,
          status: "PENDING",
        },
        select: { id: true },
      });
      await auditDelivery(tx, {
        actorId: input.capturedById,
        action: "COURIER_DOCUMENT_UPLOADED",
        targetType: "courier_document",
        targetId: row.id,
        metadata: {
          source: "document_center",
          applicationId: input.ownerId.courierApplicationId ?? null,
          companyId: input.ownerId.companyId ?? null,
          type: document.type,
        },
      });
      return row;
    });
  } catch (error) {
    // Never leave an orphaned private object when the database write fails.
    await deletePreparedCourierDocument(document);
    throw error;
  }

  logger.info("delivery.document.uploaded", {
    documentId: created.id,
    type: document.type,
    capturedById: input.capturedById,
  });
  return { ok: true, documentId: created.id };
}

/** Each decision is its own message to the courier, so the copy keys hang off it. */
const DOCUMENT_NOTIFICATION = {
  APPROVED: "courierDocumentApproved",
  REJECTED: "courierDocumentRejected",
  RESUBMISSION_REQUIRED: "courierDocumentResubmissionRequired",
} as const;

export async function reviewDocument(
  documentId: string,
  reviewerId: string,
  decision: "APPROVED" | "REJECTED" | "RESUBMISSION_REQUIRED",
  note?: string,
): Promise<{ ok: boolean; error?: string }> {
  const db = getDatabase();
  const reason = note?.trim() ?? "";

  // A courier can only act on a rejection they can read, so the reason is part
  // of the decision rather than an optional comment.
  if (decision !== "APPROVED" && reason.length === 0)
    return { ok: false, error: "reason_required" };

  const doc = await db.courierDocument.findUnique({
    where: { id: documentId },
    select: {
      id: true,
      type: true,
      status: true,
      courierApplicationId: true,
      courierApplication: {
        select: { id: true, courier: { select: { userId: true } } },
      },
    },
  });
  if (!doc) return { ok: false, error: "not_found" };

  // Company-owned documents have no courier to tell; they stay in the audit log.
  const recipientId = doc.courierApplication?.courier.userId ?? null;
  const applicationId = doc.courierApplication?.id ?? null;

  await db.$transaction(async (tx) => {
    await tx.courierDocument.update({
      where: { id: documentId },
      data: {
        status: decision,
        reviewedAt: new Date(),
        reviewedById: reviewerId,
        reviewNote: reason.length > 0 ? reason : null,
      },
    });
    await auditDelivery(tx, {
      actorId: reviewerId,
      action: "COURIER_DOCUMENT_REVIEWED",
      targetType: "courier_document",
      targetId: documentId,
      metadata: { decision, note: reason.length > 0 ? reason : null },
    });
  });

  if (recipientId) {
    // Sent after the commit so a notification failure can never roll back the
    // decision, and keyed by document + decision so a retried review is silent.
    // The payload carries references only: never a URL into private storage.
    await notifyUser({
      userId: recipientId,
      type: `courier_document_${decision.toLowerCase()}`,
      titleKey: `delivery.notifications.${DOCUMENT_NOTIFICATION[decision]}.title`,
      bodyKey: `delivery.notifications.${DOCUMENT_NOTIFICATION[decision]}.body`,
      dedupeKey: `courier-document:${documentId}:${decision}`,
      data: {
        documentId,
        applicationId,
        documentType: doc.type,
        decision,
        reviewedAt: new Date().toISOString(),
        ...(reason.length > 0 ? { note: reason } : {}),
      },
    });
  }

  logger.info("delivery.document.reviewed", { documentId, decision, reviewerId });
  return { ok: true };
}
