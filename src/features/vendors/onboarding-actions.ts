"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { headers as requestHeaders } from "next/headers";

import { getServerI18n } from "@/i18n/server";
import { logger } from "@/lib/logging/logger";
import { qrMatrix, qrPathData } from "@/lib/security/qr";
import { recordAuditEvent } from "@/server/audit/audit-log";
import { canApplyForVendor } from "@/server/auth/policies";
import { getSessionActor } from "@/server/auth/session";
import { getDatabase } from "@/server/db/client";
import { notifyAdmins } from "@/server/delivery/notifications";
import { scannableOrigin } from "@/server/security/request-origin";
import { reserveProvisionalSlug } from "@/server/vendors/registration";
import { issueVerificationHandoff } from "@/server/vendors/verification-handoff";
import {
  isUniqueConstraintError,
  loadOnboardingRow,
  stateOf,
  stepGateFailure,
  type OnboardingRow,
} from "@/server/vendors/onboarding-row";
import { AUTH_RATE_LIMITS } from "@/server/security/auth-rate-limits";
import { consumeRateLimits } from "@/server/security/rate-limit";

import { firstFieldErrors, formValue, type FormState } from "@/features/identity/form-state";
import { isAffirming, legalAcceptanceViewForFlow } from "@/features/legal/acceptance-view";
import { LEGAL_ACCEPTANCE_FIELD } from "@/features/legal/ticks";
import { recordAcceptanceDecline, recordRegistrationAcceptance } from "@/server/legal/acceptance";

import { currentOnboardingStep, onboardingHref, slugifyCompanyName } from "./onboarding";
import {
  evaluateVerificationProgress,
  isUnderReview,
  verificationHandoffHref,
} from "./verification";
import { createCompanyStepSchema, createShopStepSchema } from "./validation";

/**
 * Where a saved company step goes next. An approved shop edited from Settings stays on the
 * same page; a seller still walking the flow moves to the first unfinished step.
 */
function afterCompanySave(row: OnboardingRow, now: Date): string {
  if (row.status === "APPROVED") return "/vendor/onboarding/company?saved=1";

  const next = currentOnboardingStep({ ...stateOf(row), companyCompletedAt: now });
  return next === "review"
    ? "/vendor/onboarding/review?saved=1"
    : `${onboardingHref(next)}?saved=1`;
}

/** Same rule for step three: a live shop that edited its details returns to the form it left. */
function afterShopSave(row: OnboardingRow): string {
  if (row.status === "APPROVED") return "/vendor/onboarding/shop?saved=1";
  return "/vendor/onboarding/verification?saved=1";
}

/**
 * Step two: the company form. The first save opens the application row for an account that
 * registered as a buyer, while a seller who came through the account step already owns one and
 * this updates it — which is why the row-creating branch is conditional instead of assumed.
 */
export async function saveCompanyStepAction(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const actor = await getSessionActor();
  const { t } = await getServerI18n();

  if (!actor) {
    redirect("/sign-in?next=%2Fvendor%2Fonboarding%2Fcompany");
  }

  const row = await loadOnboardingRow(actor.id);

  if (!row && !canApplyForVendor(actor)) {
    return { status: "error", message: t("vendor.errors.notEligible") };
  }

  const gate = stepGateFailure("company", row);
  if (gate) {
    return { status: "error", message: t("studio.onboarding.errors.stepClosed") };
  }

  if (
    !consumeRateLimits([
      { key: `vendor-apply:${actor.id}`, rule: AUTH_RATE_LIMITS.vendorApplyByUser },
    ])
  ) {
    return { status: "error", message: t("vendor.errors.applyRateLimited") };
  }

  const departmentIds = formData
    .getAll("departmentIds")
    .filter((value): value is string => typeof value === "string");

  const parsed = createCompanyStepSchema(t).safeParse({
    companyName: formValue(formData, "companyName"),
    businessType: formValue(formData, "businessType"),
    businessTypeOther: formValue(formData, "businessTypeOther"),
    businessDescription: formValue(formData, "businessDescription"),
    additionalDetails: formValue(formData, "additionalDetails"),
    departmentIds,
  });

  if (!parsed.success) {
    return { status: "error", fieldErrors: firstFieldErrors(parsed.error) };
  }

  const businessType =
    parsed.data.businessType === "Other" && parsed.data.businessTypeOther
      ? parsed.data.businessTypeOther
      : parsed.data.businessType;

  const database = getDatabase();
  const uniqueDepartments = [...new Set(parsed.data.departmentIds)];
  const activeDepartments = await database.category.count({
    where: { id: { in: uniqueDepartments }, status: "ACTIVE" },
  });

  if (activeDepartments !== uniqueDepartments.length) {
    return {
      status: "error",
      fieldErrors: { departmentIds: t("studio.errors.departmentsInactive") },
    };
  }

  const now = new Date();

  try {
    if (!row) {
      const slug = await reserveProvisionalSlug(slugifyCompanyName(parsed.data.companyName));

      await database.$transaction(async (transaction) => {
        const vendor = await transaction.vendor.create({
          data: {
            ownerId: actor.id,
            // The public shop name belongs to step three. Until then the company name is
            // shown so the studio header and the status pages always have something to read.
            name: parsed.data.companyName,
            companyName: parsed.data.companyName,
            slug,
            description: parsed.data.businessDescription.slice(0, 1000),
            status: "ONBOARDING",
            businessType,
            businessDescription: parsed.data.businessDescription,
            additionalInfo: parsed.data.additionalDetails || null,
            intendedCategories: uniqueDepartments,
            companyCompletedAt: now,
            departments: { create: uniqueDepartments.map((categoryId) => ({ categoryId })) },
          },
          select: { id: true, slug: true },
        });

        await recordAuditEvent(transaction, {
          actorId: actor.id,
          action: "VENDOR_APPLICATION_SUBMITTED",
          targetType: "vendor",
          targetId: vendor.id,
          metadata: { step: "company", slug: vendor.slug },
        });
      });

      logger.info("vendor.onboarding_company", { actorId: actor.id });
      revalidatePath("/vendor");
      redirect("/vendor/onboarding/shop?saved=1");
    }

    await database.$transaction(async (transaction) => {
      await transaction.vendorDepartment.deleteMany({ where: { vendorId: row.id } });

      await transaction.vendor.update({
        where: { id: row.id },
        data: {
          companyName: parsed.data.companyName,
          // `vendors.name` is the studio title, and step three owns it once the seller has given
          // the shop one — by a completed save or by a draft that is still only typing. While the
          // title is still what the account step seeded (the registrant's own name) or what this
          // step wrote before, the company name is the best title available. Anything else can
          // only have come from the shop form, so it stays.
          ...(row.shopCompletedAt || (row.name !== row.companyName && row.name !== actor.name)
            ? {}
            : { name: parsed.data.companyName }),
          businessType,
          businessDescription: parsed.data.businessDescription,
          additionalInfo: parsed.data.additionalDetails || null,
          intendedCategories: uniqueDepartments,
          companyCompletedAt: row.companyCompletedAt ?? now,
          departments: { create: uniqueDepartments.map((categoryId) => ({ categoryId })) },
        },
      });

      await recordAuditEvent(transaction, {
        actorId: actor.id,
        action: "VENDOR_APPLICATION_SUBMITTED",
        targetType: "vendor",
        targetId: row.id,
        metadata: { step: "company" },
      });
    });

    logger.info("vendor.onboarding_company", { actorId: actor.id, vendorId: row.id });
    revalidatePath("/vendor");
    redirect(afterCompanySave(row, now));
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return { status: "error", fieldErrors: { slug: t("vendor.errors.handleTaken") } };
    }
    throw error;
  }
}

export async function saveShopStepAction(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const actor = await getSessionActor();
  const { t } = await getServerI18n();

  if (!actor) {
    redirect("/sign-in?next=%2Fvendor%2Fonboarding%2Fshop");
  }

  const row = await loadOnboardingRow(actor.id);
  if (!row || row.ownerId !== actor.id) {
    return { status: "error", message: t("studio.onboarding.errors.noApplication") };
  }

  if (stepGateFailure("shop", row)) {
    return { status: "error", message: t("studio.onboarding.errors.stepClosed") };
  }

  if (
    !consumeRateLimits([
      { key: `vendor-apply:${actor.id}`, rule: AUTH_RATE_LIMITS.vendorApplyByUser },
    ])
  ) {
    return { status: "error", message: t("vendor.errors.applyRateLimited") };
  }

  const parsed = createShopStepSchema(t).safeParse({
    shopName: formValue(formData, "shopName"),
    shopSlug: formValue(formData, "shopSlug"),
    shopPhone: formValue(formData, "shopPhone"),
    shopDescription: formValue(formData, "shopDescription"),
    address: formValue(formData, "address"),
    latitude: formValue(formData, "latitude"),
    longitude: formValue(formData, "longitude"),
  });

  if (!parsed.success) {
    return { status: "error", fieldErrors: firstFieldErrors(parsed.error) };
  }

  const database = getDatabase();
  const slugOwner = await database.vendor.findUnique({
    where: { slug: parsed.data.shopSlug },
    select: { ownerId: true },
  });

  if (slugOwner && slugOwner.ownerId !== actor.id) {
    return { status: "error", fieldErrors: { shopSlug: t("vendor.errors.handleTaken") } };
  }

  const lat = parsed.data.latitude ? Number(parsed.data.latitude) : null;
  const lng = parsed.data.longitude ? Number(parsed.data.longitude) : null;

  await database.$transaction(async (transaction) => {
    await transaction.vendor.update({
      where: { id: row.id },
      data: {
        name: parsed.data.shopName,
        slug: parsed.data.shopSlug,
        contactPhone: parsed.data.shopPhone,
        description: parsed.data.shopDescription,
        address: parsed.data.address || null,
        location: parsed.data.address || null,
        // Coordinates are only ever what the seller dropped on the map, never a guess.
        latitude: lat !== null && Number.isFinite(lat) ? lat.toFixed(7) : null,
        longitude: lng !== null && Number.isFinite(lng) ? lng.toFixed(7) : null,
        shopCompletedAt: row.shopCompletedAt ?? new Date(),
      },
    });

    await recordAuditEvent(transaction, {
      actorId: actor.id,
      action: "VENDOR_APPLICATION_SUBMITTED",
      targetType: "vendor",
      targetId: row.id,
      metadata: { step: "shop", slug: parsed.data.shopSlug },
    });
  });

  logger.info("vendor.onboarding_shop", { actorId: actor.id, vendorId: row.id });
  revalidatePath("/vendor");
  redirect(afterShopSave(row));
}

/**
 * Step four: put the captures the seller has already saved in front of an administrator.
 *
 * The uploads themselves are saved one at a time by `POST /api/vendor/onboarding/verification/
 * documents`, so by the time this runs every byte is already in private storage and the only thing
 * left to decide is whether the set is complete. That ordering is what makes the flow survivable: a
 * phone that dies mid-capture, a laptop that closes, or a log-out on the desktop all leave the
 * saved captures exactly where they were, and a seller who starts on one device and finishes on
 * another is looking at the same rows.
 *
 * Three things this action refuses to do. It never accepts a file from the request, so a crafted
 * post cannot smuggle an unvalidated upload into the review queue. It never advances a seller whose
 * mandatory captures are missing, however complete the browser's own state looks. And it never
 * re-submits an application that is already awaiting a decision — `status` is moved with a guarded
 * update, so a double-tapped button or a replayed request loses the race instead of duplicating a
 * submission.
 */
export async function submitSellerVerificationAction(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const actor = await getSessionActor();
  const { t, locale } = await getServerI18n();

  if (!actor) {
    redirect("/sign-in?next=%2Fvendor%2Fonboarding%2Fverification");
  }

  const row = await loadOnboardingRow(actor.id);
  if (!row || row.ownerId !== actor.id) {
    return { status: "error", message: t("studio.onboarding.errors.noApplication") };
  }

  if (stepGateFailure("verification", row)) {
    return { status: "error", message: t("studio.onboarding.errors.stepClosed") };
  }

  if (isUnderReview(row)) {
    return { status: "error", message: t("studio.onboarding.alreadySubmitted") };
  }

  if (
    !consumeRateLimits([
      { key: `identity-submit:${actor.id}`, rule: AUTH_RATE_LIMITS.identitySubmitByUser },
    ])
  ) {
    return { status: "error", message: t("delivery.identity.rateLimited") };
  }

  // An explicit acknowledgement, collected on the summary screen. Without it the seller has not
  // been shown what they are sending, and a manual reviewer has no basis to trust it.
  if (formValue(formData, "consent") !== "true") {
    return {
      status: "error",
      fieldErrors: { consent: t("studio.onboarding.errors.consentRequired") },
    };
  }

  const database = getDatabase();
  const savedDocuments = await database.vendorDocument.findMany({
    where: { vendorId: row.id, deletedAt: null },
    select: {
      id: true,
      type: true,
      contentType: true,
      byteSize: true,
      status: true,
      reviewNote: true,
      createdAt: true,
    },
    orderBy: { createdAt: "asc" },
  });

  const progress = evaluateVerificationProgress(savedDocuments, row);

  if (!progress.canSubmit) {
    return {
      status: "error",
      message:
        progress.missing.length > 0
          ? t("studio.onboarding.errors.requiredDocuments")
          : t("studio.onboarding.errors.resubmissionOutstanding"),
      fieldErrors: Object.fromEntries([
        ...progress.missing.map((field) => [
          field,
          t("studio.onboarding.errors.thisCaptureMissing"),
        ]),
        ...progress.outstanding.map((field) => [
          field,
          t("studio.onboarding.errors.replaceThisCapture"),
        ]),
      ]),
    };
  }

  // Anything an administrator already decided is not part of a new submission: a rejected scan the
  // seller replaced, or a capture they chose not to send again. Approved proof is left alone.
  const retiring = savedDocuments
    .filter((document) =>
      ["REJECTED", "RESUBMISSION_REQUIRED", "EXPIRED"].includes(document.status),
    )
    .map((document) => document.id);

  // Seller terms bind the account in the seller's own name, which is what this submission asks to be
  // reviewed as. The tick is read against the documents the server computed for this vendor, and a
  // submission that leaves one out is not sent at all rather than sent unagreed (§10 row 3).
  const acceptance = await legalAcceptanceViewForFlow(
    "SELLER_VERIFICATION",
    { vendorId: row.id },
    actor.id,
  );
  const affirmed = isAffirming(acceptance, formData);

  if (acceptance.controls.length > 0 && !affirmed) {
    // The account exists, so the refusal is worth keeping: what was asked and that it was not agreed to.
    await recordAcceptanceDecline({
      subjectReference: actor.id,
      documentCodes: acceptance.controls.map((control) => control.code),
      source: "SELLER_VERIFICATION",
    });

    return {
      status: "error",
      message: t("legal.acceptMissingTick"),
      fieldErrors: { [LEGAL_ACCEPTANCE_FIELD]: t("legal.acceptMissingTick") },
    };
  }

  const now = new Date();

  try {
    await database.$transaction(async (transaction) => {
      if (retiring.length > 0) {
        await transaction.vendorDocument.updateMany({
          where: { vendorId: row.id, id: { in: retiring }, deletedAt: null },
          data: { deletedAt: now },
        });
      }

      const updated = await transaction.vendor.updateMany({
        // Guarded on both halves of the state machine so a double click, a back-button resend, or a
        // second tab cannot put a pack that is already in the queue into it a second time.
        where: {
          id: row.id,
          status: { not: "PENDING" },
          verificationStatus: { notIn: ["PENDING_REVIEW", "SUBMITTED"] },
        },
        data: {
          status: "PENDING",
          verificationStatus: "PENDING_REVIEW",
          verificationSubmittedAt: now,
          reviewNote: null,
        },
      });

      if (updated.count !== 1) throw new Error("vendor-changed");

      await recordAuditEvent(transaction, {
        actorId: actor.id,
        action: "VENDOR_DOCUMENT_SUBMITTED",
        targetType: "vendor",
        targetId: row.id,
        metadata: {
          documents: progress.slots
            .filter((slot) => slot.document)
            .map((slot) => ({
              documentId: slot.document!.id,
              type: slot.document!.type,
              bytes: slot.document!.byteSize,
            })),
          resubmission: row.verificationSubmittedAt !== null,
        },
      });

      // Inside the same transaction as the submission it authorises: while the pack is unpublished the
      // writer records nothing, and once it is published there cannot be a verification queue that the
      // seller did not agree to bind themselves by.
      await recordRegistrationAcceptance(transaction, {
        subjectReference: actor.id,
        flow: "SELLER_VERIFICATION",
        locale,
        acceptedAt: now,
        links: { vendorId: row.id },
        affirmed,
      });
    });
  } catch (error) {
    logger.error("vendor.verification_submit_failed", { actorId: actor.id, error: String(error) });
    return { status: "error", message: t("studio.onboarding.errors.submitFailed") };
  }

  // The queue is a page an administrator opens; a notification only tells them it is not empty.
  await notifyAdmins({
    type: "vendor_verification_submitted",
    titleKey: "studio.notifications.sellerVerificationSubmitted.title",
    bodyKey: "studio.notifications.sellerVerificationSubmitted.body",
    dedupeKey: `vendor-verification:${row.id}:${now.getTime()}`,
    data: { vendorId: row.id },
  });

  logger.info("vendor.verification_submitted", { actorId: actor.id, vendorId: row.id });
  revalidatePath("/vendor");
  revalidatePath("/admin/vendors");
  redirect("/vendor/onboarding/review?submitted=1");
}

/**
 * Mints the link that moves the face-capture step from a desk to a phone.
 *
 * Returns the QR path data and the URL rather than an SVG string, so the browser receives geometry
 * instead of markup to inject. A deployment whose `vendor_verification_handoffs` table has not been
 * created yet fails here with a clear reason instead of a half-open panel: the link is never shown
 * unless the row behind it actually exists.
 */
export async function createVerificationHandoffAction(): Promise<
  | { ok: true; href: string; viewBox: string; darkPath: string; expiresAt: string }
  | { ok: false; reason: string }
> {
  const actor = await getSessionActor();
  if (!actor) return { ok: false, reason: "unauthenticated" };

  let issued: Awaited<ReturnType<typeof issueVerificationHandoff>>;

  try {
    issued = await issueVerificationHandoff(actor.id);
  } catch (error) {
    logger.error("vendor.verification_handoff_unavailable", {
      actorId: actor.id,
      code: error instanceof Error ? error.name : "unknown",
    });
    return { ok: false, reason: "unavailable" };
  }

  if (!issued.ok) return { ok: false, reason: issued.reason };

  // Whichever address the QR carries, it is the one the minting request agreed to: a loopback tab
  // produces this machine's network address in development and the public domain in production, so
  // the same code path is correct on a desk and after a deploy. A relative URL would be worse than
  // none — a scanner cannot open it — so an unresolvable origin closes the panel instead.
  const origin = scannableOrigin({ headers: await requestHeaders() });

  if (!origin) {
    logger.error("vendor.verification_handoff_unavailable", {
      actorId: actor.id,
      code: "no_scannable_origin",
    });
    return { ok: false, reason: "unavailable" };
  }

  const href = verificationHandoffHref(origin, issued.token);
  const { viewBox, darkPath } = qrPathData(qrMatrix(href));

  return {
    ok: true,
    href,
    viewBox,
    darkPath,
    expiresAt: issued.expiresAt.toISOString(),
  };
}
