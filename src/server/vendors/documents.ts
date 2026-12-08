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
 * Ask for new copies of named captures without rejecting the application.
 *
 * This is the middle answer an administrator needs when one scan is blurry: a rejection closes the
 * whole flow and sends the seller into an appeal, while approving over a bad image is exactly the
 * mistake a manual review exists to avoid. So the named rows are marked for resubmission, the shop
 * is put back to `ONBOARDING` with its verification state set to `RESUBMISSION_REQUIRED`, and the
 * verification step reopens with the reason on screen. The submission timestamp is cleared because there is no longer a
 * submission awaiting a decision — the audit trail and the notification keep the history.
 *
 * Only rows that are still live can be sent back, and they are selected by the vendor's own id, so
 * a request naming another shop's document simply matches nothing.
 */
export async function requestVendorResubmission(input: {
  vendorId: string;
  reviewerId: string;
  documentIds: string[];
  reason: string;
}): Promise<
  | { ok: true; documentCount: number; ownerId: string }
  | { ok: false; error: "reason_required" | "nothing_selected" | "not_found" | "already_decided" }
> {
  const reason = input.reason.trim();
  const documentIds = [...new Set(input.documentIds)].filter(Boolean);

  if (reason.length < 5) return { ok: false, error: "reason_required" };
  if (documentIds.length === 0) return { ok: false, error: "nothing_selected" };

  const database = getDatabase();
  const vendor = await database.vendor.findUnique({
    where: { id: input.vendorId },
    select: { id: true, ownerId: true, status: true },
  });

  if (!vendor) return { ok: false, error: "not_found" };
  if (vendor.status !== "PENDING") return { ok: false, error: "already_decided" };

  const now = new Date();
  let documentCount = 0;

  try {
    await database.$transaction(async (transaction) => {
      const marked = await transaction.vendorDocument.updateMany({
        // Any live capture of this shop can be sent back, including one already approved: a scan an
        // administrator ticked too quickly is the case where asking for a fresh copy is the whole
        // remedy, and refusing it here is what left a fully decided pack with no way forward.
        where: { vendorId: vendor.id, id: { in: documentIds }, deletedAt: null },
        data: {
          status: "RESUBMISSION_REQUIRED",
          reviewNote: reason,
          reviewedAt: now,
          reviewedById: input.reviewerId,
        },
      });

      if (marked.count === 0) return;
      documentCount = marked.count;

      // Guarded the same way an approval is: a second administrator deciding in the same moment
      // wins, and this request stops rather than reopening an application that has already been
      // answered. Throwing is what rolls the marked rows back again.
      const reopened = await transaction.vendor.updateMany({
        where: { id: vendor.id, status: "PENDING" },
        data: {
          status: "ONBOARDING",
          verificationStatus: "RESUBMISSION_REQUIRED",
          verificationSubmittedAt: null,
          reviewNote: reason,
          reviewedAt: now,
          reviewedById: input.reviewerId,
        },
      });

      if (reopened.count !== 1) {
        documentCount = 0;
        throw new Error("vendor-changed");
      }

      await recordAuditEvent(transaction, {
        actorId: input.reviewerId,
        action: "VENDOR_RESUBMISSION_REQUESTED",
        targetType: "vendor",
        targetId: vendor.id,
        metadata: {
          documents: marked.count,
          documentIds: documentIds.slice(0, 12),
          reason,
        },
      });
    });
  } catch (error) {
    // A lost race is an answer the seller already has, not a server fault, so it comes back as a
    // result the review page can render instead of an unhandled rejection.
    if (error instanceof Error && error.message === "vendor-changed") {
      return { ok: false, error: "already_decided" };
    }
    throw error;
  }

  if (documentCount === 0) return { ok: false, error: "nothing_selected" };

  await notifyUser({
    userId: vendor.ownerId,
    type: "vendor_resubmission_requested",
    titleKey: "studio.notifications.vendorDocumentResubmissionRequired.title",
    bodyKey: "studio.notifications.vendorDocumentResubmissionRequired.body",
    dedupeKey: `vendor-resubmission:${vendor.id}:${now.getTime()}`,
    data: { vendorId: vendor.id, documents: documentCount },
  });

  logger.info("vendor.resubmission_requested", {
    vendorId: vendor.id,
    reviewerId: input.reviewerId,
    documents: documentCount,
  });

  return { ok: true, documentCount, ownerId: vendor.ownerId };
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
