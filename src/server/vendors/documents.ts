import "server-only";

import crypto from "node:crypto";

import type { Prisma } from "@/generated/prisma/client";
import type { DeliveryDocumentStatus, DeliveryDocumentType } from "@/generated/prisma/enums";
import { logger } from "@/lib/logging/logger";
import { recordAuditEvent } from "@/server/audit/audit-log";
import { notifyUser } from "@/server/delivery/notifications";
import {
  documentExtensionFor,
  documentFilenameMatchesContentType,
  validateDocumentBytes,
  type DocumentValidationError,
} from "@/features/delivery/document-rules";
import { getDatabase } from "@/server/db/client";
import { getStorage } from "@/server/storage/object-storage";

/**
 * Seller verification uploads. This deliberately mirrors `server/delivery/documents.ts`
 * rather than inventing a second mechanism: the same content-type, magic-byte and size
 * rules, the same private storage namespace shape, the same review vocabulary, and the
 * same "never expose a private object through a public URL" serving rule.
 */

/** One server-action request carries the face capture and the NIDA scan together. */
export const SELLER_DOCUMENT_MAX_BYTES = 5 * 1024 * 1024;
export const SELLER_DOCUMENTS_TOTAL_MAX_BYTES = 20 * 1024 * 1024;

/** Both are mandatory; an administrator cannot approve a seller without them. */
export const REQUIRED_SELLER_DOCUMENT_TYPES = [
  "SELFIE",
  "NIDA_CARD",
] as const satisfies readonly DeliveryDocumentType[];

/** Supporting evidence a seller may attach; none of these block a submission. */
export const OPTIONAL_SELLER_DOCUMENT_FIELDS = {
  businessLicence: "BUSINESS_LICENCE",
  registrationCert: "BUSINESS_REGISTRATION_CERT",
  taxCertificate: "TAX_CERTIFICATE",
} as const satisfies Record<string, DeliveryDocumentType>;

export type OptionalSellerDocumentField = keyof typeof OPTIONAL_SELLER_DOCUMENT_FIELDS;

export interface PreparedVendorDocument {
  type: DeliveryDocumentType;
  storageKey: string;
  contentType: string;
  byteSize: number;
  contentHash: string;
  bytes: Uint8Array;
}

export type PrepareVendorDocumentResult =
  { ok: true; document: PreparedVendorDocument } | { ok: false; error: DocumentValidationError };

/**
 * Validate and address a private seller document without touching storage, so a
 * submission can check every file before any byte is written.
 */
export function prepareVendorDocument(input: {
  vendorId: string;
  type: DeliveryDocumentType;
  filename?: string;
  bytes: Uint8Array;
  contentType: string;
  maxBytes?: number;
}): PrepareVendorDocumentResult {
  if (input.filename && !documentFilenameMatchesContentType(input.filename, input.contentType)) {
    return { ok: false, error: "invalid_file_extension" };
  }

  const error = validateDocumentBytes(
    input.bytes,
    input.contentType,
    input.maxBytes ?? SELLER_DOCUMENT_MAX_BYTES,
  );
  if (error) return { ok: false, error };

  const extension = documentExtensionFor(input.contentType);
  if (!extension) return { ok: false, error: "invalid_content_type" };

  // A fresh uuid per object: the row id is generated here so the key and the database row
  // agree, and a resubmission can never overwrite the file an administrator already read.
  const documentId = crypto.randomUUID();
  const storageKey = `vendor-documents/${input.vendorId}/${documentId}.${extension}`;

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

export async function storePreparedVendorDocument(document: PreparedVendorDocument): Promise<void> {
  await getStorage().put(document.storageKey, document.bytes, document.contentType);
}

export async function deletePreparedVendorDocument(
  document: PreparedVendorDocument,
): Promise<void> {
  try {
    await getStorage().delete(document.storageKey);
  } catch (error) {
    logger.error("vendor.document.cleanup_failed", {
      storageKey: document.storageKey,
      error: String(error),
    });
  }
}

const vendorDocumentSummarySelect = {
  id: true,
  type: true,
  contentType: true,
  byteSize: true,
  status: true,
  reviewNote: true,
  reviewedAt: true,
  createdAt: true,
  deletedAt: true,
} as const;

export async function listVendorDocuments(vendorId: string) {
  return getDatabase().vendorDocument.findMany({
    where: { vendorId, deletedAt: null },
    select: vendorDocumentSummarySelect,
    orderBy: { createdAt: "asc" },
  });
}

/** Full row, including the storage key. Only the private route may use this. */
export async function getVendorDocumentAccess(documentId: string) {
  return getDatabase().vendorDocument.findUnique({
    where: { id: documentId },
    select: {
      ...vendorDocumentSummarySelect,
      storageKey: true,
      vendorId: true,
      vendor: { select: { ownerId: true, name: true } },
    },
  });
}

/**
 * A seller reads their own uploads and nothing else; administrators read every upload.
 * There is no shared link, no public bucket and no service-worker caching behind this.
 */
export function canReadVendorDocument(
  viewer: { id: string; role: string; vendor: { id: string } | null },
  document: { vendorId: string },
): boolean {
  if (viewer.role === "ADMIN") return true;
  return viewer.vendor?.id === document.vendorId;
}

export type VendorDocumentDecision = "APPROVED" | "REJECTED" | "RESUBMISSION_REQUIRED";

const VENDOR_DOCUMENT_NOTIFICATION = {
  APPROVED: "vendorDocumentApproved",
  REJECTED: "vendorDocumentRejected",
  RESUBMISSION_REQUIRED: "vendorDocumentResubmissionRequired",
} as const;

/**
 * Decide one seller document. Reason is mandatory for anything but an approval so a
 * rejected upload can actually be acted on. Returns false when the row is gone.
 */
export async function reviewVendorDocument(
  documentId: string,
  reviewerId: string,
  decision: VendorDocumentDecision,
  note?: string,
): Promise<{ ok: boolean; error?: string }> {
  const db = getDatabase();
  const reason = note?.trim() ?? "";

  if (decision !== "APPROVED" && reason.length === 0)
    return { ok: false, error: "reason_required" };

  const document = await db.vendorDocument.findUnique({
    where: { id: documentId },
    select: { id: true, type: true, vendorId: true, deletedAt: true },
  });

  if (!document || document.deletedAt) return { ok: false, error: "not_found" };

  await db.$transaction(async (transaction) => {
    await transaction.vendorDocument.update({
      where: { id: documentId },
      data: {
        status: decision,
        reviewedAt: new Date(),
        reviewedById: reviewerId,
        reviewNote: reason.length > 0 ? reason : null,
      },
    });

    await recordAuditEvent(transaction, {
      actorId: reviewerId,
      action: "VENDOR_DOCUMENT_REVIEWED",
      targetType: "vendor_document",
      targetId: documentId,
      metadata: { decision, note: reason.length > 0 ? reason : null },
    });
  });

  const owner = await db.vendor.findUnique({
    where: { id: document.vendorId },
    select: { ownerId: true },
  });

  if (owner) {
    // References only: never a URL into private storage.
    await notifyUser({
      userId: owner.ownerId,
      type: `vendor_document_${decision.toLowerCase()}`,
      titleKey: `studio.notifications.${VENDOR_DOCUMENT_NOTIFICATION[decision]}.title`,
      bodyKey: `studio.notifications.${VENDOR_DOCUMENT_NOTIFICATION[decision]}.body`,
      dedupeKey: `vendor-document:${documentId}:${decision}`,
      data: { documentId, documentType: document.type, decision },
    });
  }

  logger.info("vendor.document.reviewed", { documentId, decision, reviewerId });
  return { ok: true };
}

/**
 * Stamp every still-pending upload of a submission with the outcome of the whole review,
 * inside the same transaction that moves the vendor. A document an administrator already
 * decided individually keeps its own note.
 */
export async function decidePendingVendorDocuments(
  transaction: Prisma.TransactionClient,
  vendorId: string,
  decision: DeliveryDocumentStatus,
  reviewerId: string,
  note: string | null,
): Promise<number> {
  const updated = await transaction.vendorDocument.updateMany({
    where: { vendorId, deletedAt: null, status: "PENDING" },
    data: {
      status: decision,
      reviewedAt: new Date(),
      reviewedById: reviewerId,
      reviewNote: note,
    },
  });

  return updated.count;
}
