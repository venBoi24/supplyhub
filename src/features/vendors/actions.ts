"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { getServerI18n } from "@/i18n/server";
import { logger } from "@/lib/logging/logger";
import { recordAuditEvent } from "@/server/audit/audit-log";
import { canReviewVendorApplication } from "@/server/auth/policies";
import { getSessionActor } from "@/server/auth/session";
import { getDatabase } from "@/server/db/client";
import { notifyUser } from "@/server/delivery/notifications";
import {
  decidePendingVendorDocuments,
  reviewVendorDocument,
  type VendorDocumentDecision,
} from "@/server/vendors/documents";

import { firstFieldErrors, formValue, type FormState } from "@/features/identity/form-state";
import {
  createVendorAppealReviewSchema,
  createVendorAppealSchema,
  createVendorReviewSchema,
} from "@/features/identity/validation";

/**
 * The single administrator decision that opens a shop.
 *
 * A seller submits company details, shop details and identity documents as one application,
 * so approving must move the vendor row, its verification record, every pending upload and
 * the owner's role together. Splitting that across two pages would let an admin approve a
 * shop whose face photo nobody looked at.
 */
export async function reviewVendorApplicationAction(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const actor = await getSessionActor();
  const { t } = await getServerI18n();

  if (!actor) {
    redirect("/sign-in?next=/admin/vendors");
  }

  if (!canReviewVendorApplication(actor)) {
    return { status: "error", message: t("admin.errors.vendorReviewForbidden") };
  }

  const parsed = createVendorReviewSchema(t).safeParse({
    vendorId: formValue(formData, "vendorId"),
    decision: formValue(formData, "decision"),
    note: formValue(formData, "note"),
  });

  if (!parsed.success) {
    return { status: "error", fieldErrors: firstFieldErrors(parsed.error) };
  }

  const vendor = await getDatabase().vendor.findUnique({
    where: { id: parsed.data.vendorId },
    select: {
      id: true,
      ownerId: true,
      status: true,
      _count: { select: { documents: { where: { deletedAt: null, status: "PENDING" } } } },
    },
  });

  if (!vendor) {
    return { status: "error", message: t("admin.errors.applicationGone") };
  }

  if (vendor.status !== "PENDING") {
    return {
      status: "error",
      message: t("admin.errors.applicationAlreadyReviewed"),
    };
  }

  const approving = parsed.data.decision === "approve";
  const note = parsed.data.note || null;

  if (approving && vendor._count.documents === 0) {
    return { status: "error", message: t("admin.errors.noVerificationDocuments") };
  }

  const now = new Date();

  const reviewed = await getDatabase().$transaction(async (transaction) => {
    const updated = await transaction.vendor.updateMany({
      where: { id: vendor.id, status: "PENDING" },
      data: approving
        ? {
            status: "APPROVED",
            verificationStatus: "APPROVED",
            verifiedAt: now,
            reviewNote: null,
            reviewedAt: now,
            reviewedById: actor.id,
          }
        : {
            status: "REJECTED",
            verificationStatus: "REJECTED",
            reviewNote: note,
            reviewedAt: now,
            reviewedById: actor.id,
          },
    });

    if (updated.count !== 1) {
      return false;
    }

    await decidePendingVendorDocuments(
      transaction,
      vendor.id,
      approving ? "APPROVED" : "REJECTED",
      actor.id,
      approving ? null : note,
    );

    if (approving) {
      await transaction.user.updateMany({
        where: { id: vendor.ownerId, role: "CUSTOMER" },
        data: { role: "VENDOR" },
      });
    }

    await recordAuditEvent(transaction, {
      actorId: actor.id,
      action: approving ? "VENDOR_APPROVED" : "VENDOR_REJECTED",
      targetType: "vendor",
      targetId: vendor.id,
      metadata: {
        previousStatus: "PENDING",
        newStatus: approving ? "APPROVED" : "REJECTED",
      },
    });

    return true;
  });

  if (!reviewed) {
    return {
      status: "error",
      message: t("admin.errors.reviewedByOtherAdmin"),
    };
  }

  logger.info("vendor.application_reviewed", {
    actorId: actor.id,
    vendorId: vendor.id,
    decision: approving ? "APPROVED" : "REJECTED",
  });

  await notifyUser({
    userId: vendor.ownerId,
    type: approving ? "vendor_verification_approved" : "vendor_verification_rejected",
    titleKey: `studio.notifications.${approving ? "sellerVerificationApproved" : "sellerVerificationRejected"}.title`,
    bodyKey: `studio.notifications.${approving ? "sellerVerificationApproved" : "sellerVerificationRejected"}.body`,
    dedupeKey: `vendor-verification:${vendor.id}:${approving ? "approved" : "rejected"}:${now.getTime()}`,
    data: { vendorId: vendor.id, ...(note ? { note } : {}) },
  });

  revalidatePath("/admin/vendors");
  revalidatePath("/vendor");
  redirect(`/admin/vendors/${vendor.id}?reviewed=${approving ? "approved" : "rejected"}`);
}

export async function submitVendorAppealAction(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const actor = await getSessionActor();
  const { t } = await getServerI18n();
  if (!actor) redirect("/sign-in?next=/vendor");
  if (actor.status !== "ACTIVE") {
    return { status: "error", message: t("vendor.errors.activeAccountRequired") };
  }

  const parsed = createVendorAppealSchema(t).safeParse({ reason: formValue(formData, "reason") });
  if (!parsed.success) return { status: "error", fieldErrors: firstFieldErrors(parsed.error) };

  const submitted = await getDatabase().$transaction(async (transaction) => {
    const vendor = await transaction.vendor.findFirst({
      where: { ownerId: actor.id, status: "REJECTED", appealedAt: null },
      select: { id: true },
    });
    if (!vendor) return false;
    const update = await transaction.vendor.updateMany({
      where: { id: vendor.id, status: "REJECTED", appealedAt: null },
      data: { appealReason: parsed.data.reason, appealedAt: new Date() },
    });
    if (update.count !== 1) return false;
    await recordAuditEvent(transaction, {
      actorId: actor.id,
      action: "VENDOR_APPEAL_SUBMITTED",
      targetType: "vendor",
      targetId: vendor.id,
    });
    return true;
  });
  if (!submitted) {
    return {
      status: "error",
      message: t("vendor.errors.appealOnceOnly"),
    };
  }
  revalidatePath("/vendor");
  revalidatePath("/admin/vendors");
  return { status: "success", message: t("vendor.success.appealSent") };
}

export async function reviewVendorAppealAction(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const actor = await getSessionActor();
  const { t } = await getServerI18n();
  if (!actor || !canReviewVendorApplication(actor)) {
    return { status: "error", message: t("admin.errors.accessRequired") };
  }

  const parsed = createVendorAppealReviewSchema(t).safeParse({
    vendorId: formValue(formData, "vendorId"),
    decision: formValue(formData, "decision"),
    note: formValue(formData, "note"),
  });
  if (!parsed.success) return { status: "error", fieldErrors: firstFieldErrors(parsed.error) };

  const status = parsed.data.decision === "approve" ? "APPROVED" : "REJECTED";
  const resolved = await getDatabase().$transaction(async (transaction) => {
    const vendor = await transaction.vendor.findFirst({
      where: {
        id: parsed.data.vendorId,
        status: "REJECTED",
        appealedAt: { not: null },
        appealReviewedAt: null,
      },
      select: { id: true, ownerId: true },
    });
    if (!vendor) return false;

    const update = await transaction.vendor.updateMany({
      where: {
        id: vendor.id,
        status: "REJECTED",
        appealedAt: { not: null },
        appealReviewedAt: null,
      },
      data: {
        status,
        appealReviewedAt: new Date(),
        appealReviewNote: parsed.data.note || null,
        ...(status === "APPROVED" ? { reviewedAt: new Date(), reviewedById: actor.id } : {}),
      },
    });
    if (update.count !== 1) return false;
    if (status === "APPROVED") {
      await transaction.user.updateMany({
        where: { id: vendor.ownerId, role: { in: ["CUSTOMER", "VENDOR"] } },
        data: {
          role: "VENDOR",
          status: "ACTIVE",
          sessionVersion: { increment: 1 },
        },
      });
    }
    await recordAuditEvent(transaction, {
      actorId: actor.id,
      action: "VENDOR_APPEAL_REVIEWED",
      targetType: "vendor",
      targetId: vendor.id,
      metadata: { decision: status },
    });
    return true;
  });

  if (!resolved) {
    return { status: "error", message: t("admin.errors.appealUnavailable") };
  }
  revalidatePath("/admin/vendors");
  revalidatePath("/admin/users");
  revalidatePath("/vendor");
  return {
    status: "success",
    message:
      parsed.data.decision === "approve"
        ? t("admin.success.appealApproved")
        : t("admin.success.appealDeclined"),
  };
}

/**
 * Decide one upload on its own, before the whole submission is approved. A blurry NIDA scan
 * can be sent back for a fresh photo without rejecting the studio with it.
 */
export async function reviewVendorDocumentAction(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const actor = await getSessionActor();
  const { t } = await getServerI18n();

  if (!actor || !canReviewVendorApplication(actor)) {
    return { status: "error", message: t("admin.errors.vendorReviewForbidden") };
  }

  const parsed = z
    .object({
      documentId: z.uuid(),
      decision: z.enum(["APPROVED", "REJECTED", "RESUBMISSION_REQUIRED"]),
      note: z.string().trim().max(500).optional(),
    })
    .safeParse({
      documentId: formValue(formData, "documentId"),
      decision: formValue(formData, "decision"),
      note: formValue(formData, "note") || undefined,
    });

  if (!parsed.success) {
    return { status: "error", message: t("common.errors.invalidInput") };
  }

  const result = await reviewVendorDocument(
    parsed.data.documentId,
    actor.id,
    parsed.data.decision as VendorDocumentDecision,
    parsed.data.note,
  );

  if (!result.ok) {
    return {
      status: "error",
      message:
        result.error === "reason_required"
          ? t("validation.explainDecisionToVendor")
          : t("admin.errors.applicationGone"),
    };
  }

  revalidatePath("/admin/vendors");
  return { status: "success", message: t("admin.noticeDocumentReviewed") };
}
