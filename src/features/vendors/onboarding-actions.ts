"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { Prisma } from "@/generated/prisma/client";
import type {
  DeliveryDocumentType,
  VendorStatus,
  VendorVerificationStatus,
} from "@/generated/prisma/enums";
import { getServerI18n } from "@/i18n/server";
import { logger } from "@/lib/logging/logger";
import { recordAuditEvent } from "@/server/audit/audit-log";
import { canApplyForVendor } from "@/server/auth/policies";
import { getSessionActor } from "@/server/auth/session";
import { getDatabase } from "@/server/db/client";
import { notifyAdmins } from "@/server/delivery/notifications";
import { AUTH_RATE_LIMITS } from "@/server/security/auth-rate-limits";
import { consumeRateLimits } from "@/server/security/rate-limit";
import {
  deletePreparedVendorDocument,
  OPTIONAL_SELLER_DOCUMENT_FIELDS,
  prepareVendorDocument,
  REQUIRED_SELLER_DOCUMENT_TYPES,
  SELLER_DOCUMENTS_TOTAL_MAX_BYTES,
  storePreparedVendorDocument,
  type PreparedVendorDocument,
} from "@/server/vendors/documents";

import { firstFieldErrors, formValue, type FormState } from "@/features/identity/form-state";

import {
  canOpenStep,
  currentOnboardingStep,
  onboardingHref,
  slugifyCompanyName,
  type OnboardingState,
  type OnboardingStep,
} from "./onboarding";
import { createCompanyStepSchema, createShopStepSchema } from "./validation";

function isUniqueConstraintError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

const onboardingSelect = {
  id: true,
  ownerId: true,
  status: true,
  name: true,
  slug: true,
  companyName: true,
  verificationStatus: true,
  companyCompletedAt: true,
  shopCompletedAt: true,
  verificationSubmittedAt: true,
} as const;

type OnboardingRow = {
  id: string;
  ownerId: string;
  name: string;
  slug: string;
  companyName: string | null;
  status: VendorStatus;
  verificationStatus: VendorVerificationStatus;
} & OnboardingState;

async function loadOnboardingRow(ownerId: string): Promise<OnboardingRow | null> {
  return getDatabase().vendor.findUnique({ where: { ownerId }, select: onboardingSelect });
}

function stateOf(row: OnboardingRow): OnboardingState {
  return {
    companyCompletedAt: row.companyCompletedAt,
    shopCompletedAt: row.shopCompletedAt,
    verificationSubmittedAt: row.verificationSubmittedAt,
  };
}

/**
 * Steps are re-checked here as well as in the page. A page guard only stops someone typing
 * a URL; this stops a crafted form post, which is the request the server has to trust.
 *
 * An approved shop keeps editing its company and shop details from the same two steps —
 * that is where those fields live now — but verification only reopens when an
 * administrator has asked for the documents again.
 */
function stepGateFailure(target: OnboardingStep, row: OnboardingRow | null): boolean {
  if (!row) return target !== "company";

  if (row.status === "ONBOARDING") return !canOpenStep(target, stateOf(row));
  if (row.status === "APPROVED") {
    return target === "verification" && row.verificationStatus === "APPROVED";
  }

  return true;
}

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

/** The handle has to exist before the shop step lets the owner choose one. */
async function reserveProvisionalSlug(base: string): Promise<string> {
  const database = getDatabase();

  for (let attempt = 0; attempt < 40; attempt += 1) {
    const candidate = attempt === 0 ? base : `${base}-${Math.random().toString(36).slice(2, 7)}`;
    const taken = await database.vendor.findUnique({
      where: { slug: candidate },
      select: { id: true },
    });
    if (!taken) return candidate;
  }

  return `${base}-${Date.now().toString(36)}`;
}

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
          // Only an unfinished shop falls back to the company name; a chosen shop name wins.
          ...(row.shopCompletedAt ? {} : { name: parsed.data.companyName }),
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

async function readUpload(file: FormDataEntryValue | null) {
  if (!(file instanceof File) || file.size === 0) return null;
  return {
    filename: file.name,
    contentType: file.type,
    bytes: new Uint8Array(await file.arrayBuffer()),
  };
}

export async function submitSellerVerificationAction(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const actor = await getSessionActor();
  const { t } = await getServerI18n();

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

  if (
    !consumeRateLimits([
      { key: `identity-submit:${actor.id}`, rule: AUTH_RATE_LIMITS.identitySubmitByUser },
    ])
  ) {
    return { status: "error", message: t("delivery.identity.rateLimited") };
  }

  const selfie = await readUpload(formData.get("selfie"));
  const nida = await readUpload(formData.get("nida"));

  if (!selfie || !nida) {
    return { status: "error", message: t("studio.onboarding.errors.requiredDocuments") };
  }

  const sources: Record<string, { filename: string; contentType: string; bytes: Uint8Array }> = {
    selfie,
    nida,
  };

  const uploads: { field: string; type: DeliveryDocumentType }[] = [
    { field: "selfie", type: "SELFIE" },
    { field: "nida", type: "NIDA_CARD" },
  ];

  for (const [field, type] of Object.entries(OPTIONAL_SELLER_DOCUMENT_FIELDS)) {
    const upload = await readUpload(formData.get(field));
    if (upload) {
      sources[field] = upload;
      uploads.push({ field, type });
    }
  }

  // Check every file before a single byte reaches storage, so a rejected submission
  // cannot leave half an identity document on disk.
  const prepared: PreparedVendorDocument[] = [];
  let totalBytes = 0;

  for (const slot of uploads) {
    const upload = sources[slot.field];
    if (!upload) continue;

    const result = prepareVendorDocument({
      vendorId: row.id,
      type: slot.type,
      filename: upload.filename,
      bytes: upload.bytes,
      contentType: upload.contentType,
    });

    if (!result.ok) {
      await Promise.all(prepared.map((document) => deletePreparedVendorDocument(document)));
      return { status: "error", message: t(`studio.onboarding.errors.${result.error}`) };
    }

    totalBytes += result.document.byteSize;
    if (totalBytes > SELLER_DOCUMENTS_TOTAL_MAX_BYTES) {
      await Promise.all(prepared.map((document) => deletePreparedVendorDocument(document)));
      return { status: "error", message: t("validation.documentsTooLarge") };
    }

    prepared.push(result.document);
  }

  const missing = REQUIRED_SELLER_DOCUMENT_TYPES.filter(
    (type) => !prepared.some((document) => document.type === type),
  );
  if (missing.length > 0) {
    await Promise.all(prepared.map((document) => deletePreparedVendorDocument(document)));
    return { status: "error", message: t("studio.onboarding.errors.requiredDocuments") };
  }

  for (const document of prepared) {
    try {
      await storePreparedVendorDocument(document);
    } catch {
      await Promise.all(prepared.map((item) => deletePreparedVendorDocument(item)));
      return { status: "error", message: t("studio.errors.photoUploadFailed") };
    }
  }

  const database = getDatabase();
  const now = new Date();

  try {
    await database.$transaction(async (transaction) => {
      // A resubmission replaces the previous set instead of stacking old scans behind it.
      await transaction.vendorDocument.updateMany({
        where: { vendorId: row.id, deletedAt: null },
        data: { deletedAt: now },
      });

      await transaction.vendorDocument.createMany({
        data: prepared.map((document) => ({
          vendorId: row.id,
          type: document.type,
          storageKey: document.storageKey,
          contentType: document.contentType,
          byteSize: document.byteSize,
          contentHash: document.contentHash,
          status: "PENDING" as const,
          createdAt: now,
          updatedAt: now,
        })),
      });

      const updated = await transaction.vendor.updateMany({
        where: { id: row.id },
        data: {
          status: "PENDING",
          verificationStatus: "SUBMITTED",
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
        metadata: { documents: prepared.map((document) => document.type) },
      });
    });
  } catch (error) {
    await Promise.all(prepared.map((document) => deletePreparedVendorDocument(document)));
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
