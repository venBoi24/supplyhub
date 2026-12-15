"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { getServerI18n } from "@/i18n/server";
import type { FormState } from "@/features/identity/form-state";
import { getSessionActor } from "@/server/auth/session";
import { AUTH_RATE_LIMITS } from "@/server/security/auth-rate-limits";
import { consumeRateLimits } from "@/server/security/rate-limit";
import {
  requireActor,
  requireAdmin,
  requireApprovedCourier,
  requireApprovedDeliveryCompany,
  requireApprovedVendor,
  requireCourier,
  requireDeliveryCompany,
} from "@/server/auth/guards";
import { getDatabase } from "@/server/db/client";
import { buildViewerContext } from "@/server/delivery/viewer";
import {
  canManageShipment,
  canReadPrivateDocument,
  type ViewerContext,
} from "@/server/delivery/access";
import {
  acceptAssignment,
  assignCompanyAssignmentToDriver,
  declineAssignment,
  offerAssignment,
  reassignShipment,
} from "@/server/delivery/assignments";
import {
  cancelShipment,
  expireDueAssignments,
  getShipmentAccessResource,
  transitionShipment,
  withdrawAssignment,
} from "@/server/delivery/shipments";
import { startMatching, tickShipmentMatching } from "@/server/delivery/matching";
import {
  resubmitCourierApplication,
  setCourierAvailability,
  updateCourierProfile,
} from "@/server/delivery/couriers";
import {
  createDeliveryCompany,
  createCompanyVehicle,
  inviteCompanyDriver,
  setCompanyDriverAvailability,
  setCompanyDriverStatus,
  submitDeliveryCompanyApplication,
  assignDriverToVehicle,
  updateCompanyProfile,
  updateCompanyVehicle,
  reviewDeliveryCompany,
} from "@/server/delivery/companies";
import {
  activateDriverAccount,
  cancelManagedDriverAccount,
  confirmDriverIdentityDetails,
  createManagedDriverAccount,
  removeManagedCourierAssociation,
  resendDriverActivation,
  setManagedCourierAvailability,
  setManagedCourierStatus,
  updateManagedDriverDetails,
  updateManagedCourierServiceArea,
  type ManagedDriverUploadFile,
} from "@/server/delivery/seller-couriers";
import { hashPassword } from "@/server/auth/password";
import { createPasswordField, createPhoneNumberSchema } from "@/features/identity/validation";
import type { Translator } from "@/i18n/dictionary";
import { verifyOtp, requestCompletionOtp } from "@/server/delivery/proofs";
import {
  FEE_AMOUNT_PATTERN,
  confirmDeliveryFeeWithProof,
  normalizeFeeCollectionMethods,
  recordDeliveryFee,
  setFeeCollectionMethods,
} from "@/server/delivery/fees";
import { confirmPickup } from "@/server/delivery/pickup";
import { openShipmentDispute, resolveShipmentDispute } from "@/server/delivery/disputes";
import { reviewCourierApplication } from "@/server/delivery/couriers";
import { computeQuote } from "@/server/delivery/pricing";
import { uploadDocument, reviewDocument } from "@/server/delivery/documents";
import { submitIdentityVerification, type IdentityUploadFile } from "@/server/delivery/identity";
import { IDENTITY_UPLOAD_FIELDS } from "@/features/delivery/identity-rules";
import { IDENTITY_DOCUMENT_MAX_BYTES } from "@/features/delivery/document-rules";
import { getDocumentAccess } from "@/server/delivery/queries";
import { deliverAccountEmail } from "@/server/email/account-email";
import { logger } from "@/lib/logging/logger";
import type { CourierAvailability, ShipmentStatus } from "@/generated/prisma/enums";

const uuid = z.string().uuid();

function message(
  t: (key: string, values?: Record<string, string | number>) => string,
  error?: string,
) {
  return t(`delivery.errors.${error ?? "unknown"}`);
}

async function viewerFor(): Promise<ViewerContext | null> {
  const actor = await getSessionActor();
  if (!actor) return null;
  return buildViewerContext(actor);
}

async function authorizeManageShipment(
  viewer: ViewerContext,
  shipmentId: string,
): Promise<{ ok: boolean; error?: string }> {
  const resource = await getShipmentAccessResource(shipmentId);
  if (!resource) return { ok: false, error: "not_found" };
  if (!canManageShipment(viewer, resource)) return { ok: false, error: "forbidden" };
  return { ok: true };
}

function actorRoleFor(role: ViewerContext["role"]): "SELLER" | "COURIER" | "ADMIN" {
  if (role === "VENDOR") return "SELLER";
  if (role === "ADMIN") return "ADMIN";
  return "COURIER";
}

// ---------------------------------------------------------------- shipment transitions

const transitionSchema = z.object({
  shipmentId: uuid,
  to: z.enum([
    "READY_FOR_PICKUP",
    "ACCEPTED",
    "ARRIVED_AT_PICKUP",
    "PICKED_UP",
    "IN_TRANSIT",
    "OUT_FOR_DELIVERY",
    "ARRIVED_AT_DESTINATION",
    "DELIVERED",
    "FAILED",
    "RETURNED",
    "CANCELLED",
  ]),
  note: z.string().trim().max(1000).optional(),
  // Whatever the reporting device measured; absent means the device did not share a fix.
  latitude: z.coerce.number().min(-90).max(90).optional(),
  longitude: z.coerce.number().min(-180).max(180).optional(),
  accuracyMeters: z.coerce.number().int().min(0).max(100_000).optional(),
  failureReason: z
    .enum([
      "BUYER_UNAVAILABLE",
      "INCORRECT_ADDRESS",
      "BUYER_REFUSED",
      "UNREACHABLE_DESTINATION",
      "PACKAGE_DAMAGED",
      "PACKAGE_LOST",
      "SELLER_NOT_READY",
      "COURIER_CANCELLED",
      "EXTERNAL_PROVIDER_FAILURE",
      "OTHER",
    ])
    .optional(),
});

export async function transitionShipmentAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { t } = await getServerI18n();
  const viewer = await viewerFor();
  if (!viewer) return { status: "error", message: t("auth.errors.signInRequired") };

  const parsed = transitionSchema.safeParse({
    shipmentId: formData.get("shipmentId"),
    to: formData.get("to"),
    note: (formData.get("note") as string) || undefined,
    failureReason: (formData.get("failureReason") as string) || undefined,
    latitude: (formData.get("latitude") as string) || undefined,
    longitude: (formData.get("longitude") as string) || undefined,
    accuracyMeters: (formData.get("accuracyMeters") as string) || undefined,
  });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const auth = await authorizeManageShipment(viewer, parsed.data.shipmentId);
  if (!auth.ok) return { status: "error", message: message(t, auth.error) };

  const result = await transitionShipment({
    shipmentId: parsed.data.shipmentId,
    to: parsed.data.to as ShipmentStatus,
    actorId: viewer.userId,
    actorRole: actorRoleFor(viewer.role),
    note: parsed.data.note,
    failureReason: parsed.data.failureReason,
    latitude: parsed.data.latitude,
    longitude: parsed.data.longitude,
  });
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.statusUpdated") };
}

const cancelSchema = z.object({
  shipmentId: uuid,
  reason: z.string().trim().min(3).max(500),
});

export async function cancelShipmentAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { t } = await getServerI18n();
  const viewer = await viewerFor();
  if (!viewer) return { status: "error", message: t("auth.errors.signInRequired") };

  const parsed = cancelSchema.safeParse({
    shipmentId: formData.get("shipmentId"),
    reason: formData.get("reason"),
  });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const resource = await getShipmentAccessResource(parsed.data.shipmentId);
  if (!resource) return { status: "error", message: message(t, "not_found") };

  const allowed =
    viewer.role === "ADMIN" ||
    (viewer.role === "VENDOR" && viewer.vendorId === resource.vendorId) ||
    (viewer.role === "CUSTOMER" && viewer.userId === resource.customerId);
  if (!allowed) return { status: "error", message: message(t, "forbidden") };

  const result = await cancelShipment(parsed.data.shipmentId, viewer.userId, parsed.data.reason);
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.cancelled") };
}

// ---------------------------------------------------------------- assignments

export async function acceptAssignmentAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { courierId } = await requireApprovedCourier("/courier");
  const { t } = await getServerI18n();

  const parsed = z.object({ assignmentId: uuid }).safeParse({
    assignmentId: formData.get("assignmentId"),
  });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const result = await acceptAssignment(parsed.data.assignmentId, courierId);
  if (!result.ok) {
    // A late click hands the shipment to the next driver immediately.
    if (result.error === "expired" && result.shipmentId) {
      await tickShipmentMatching(result.shipmentId);
    }
    return { status: "error", message: message(t, result.error) };
  }

  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.assignmentAccepted") };
}

export async function declineAssignmentAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { courierId } = await requireApprovedCourier("/courier");
  const { t } = await getServerI18n();

  const parsed = z
    .object({ assignmentId: uuid, reason: z.string().trim().max(500).optional() })
    .safeParse({
      assignmentId: formData.get("assignmentId"),
      reason: (formData.get("reason") as string) || undefined,
    });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const result = await declineAssignment(parsed.data.assignmentId, courierId, parsed.data.reason);
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  if (result.shipmentId) {
    try {
      await startMatching(result.shipmentId);
    } catch (error) {
      logger.error("delivery.match.after_decline_failed", {
        shipmentId: result.shipmentId,
        error: String(error),
      });
    }
  }

  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.assignmentDeclined") };
}

/**
 * Seller-triggered retry after a round of independent drivers passed. It re-opens
 * the search but never lets the seller pick a driver: the engine still ranks and
 * offers, and drivers who explicitly declined stay out.
 */
export async function restartMatchingAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { vendorId } = await requireApprovedVendor("/vendor/deliveries");
  const { t } = await getServerI18n();

  const parsed = z
    .object({ shipmentId: uuid })
    .safeParse({ shipmentId: formData.get("shipmentId") });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const resource = await getShipmentAccessResource(parsed.data.shipmentId);
  if (!resource || resource.vendorId !== vendorId) {
    return { status: "error", message: message(t, "not_found") };
  }

  const result = await startMatching(parsed.data.shipmentId, { retry: true });
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.matchingStarted") };
}

const offerSchema = z.object({
  shipmentId: uuid,
  courierId: uuid.optional(),
  companyId: uuid.optional(),
  note: z.string().trim().max(500).optional(),
});

export async function offerAssignmentAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { t } = await getServerI18n();
  const viewer = await viewerFor();
  if (!viewer) return { status: "error", message: t("auth.errors.signInRequired") };

  const parsed = offerSchema.safeParse({
    shipmentId: formData.get("shipmentId"),
    courierId: (formData.get("courierId") as string) || undefined,
    companyId: (formData.get("companyId") as string) || undefined,
    note: (formData.get("note") as string) || undefined,
  });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const resource = await getShipmentAccessResource(parsed.data.shipmentId);
  if (!resource) return { status: "error", message: message(t, "not_found") };

  const allowed =
    viewer.role === "ADMIN" || (viewer.role === "VENDOR" && viewer.vendorId === resource.vendorId);
  if (!allowed) return { status: "error", message: message(t, "forbidden") };

  const result = await offerAssignment({
    shipmentId: parsed.data.shipmentId,
    courierId: parsed.data.courierId ?? null,
    companyId: parsed.data.companyId ?? null,
    assignedById: viewer.userId,
    note: parsed.data.note,
    sellerInitiated: viewer.role === "VENDOR",
  });
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.assigned") };
}

export async function withdrawAssignmentAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { t } = await getServerI18n();
  const viewer = await viewerFor();
  if (!viewer) return { status: "error", message: t("auth.errors.signInRequired") };

  const parsed = z
    .object({ shipmentId: uuid })
    .safeParse({ shipmentId: formData.get("shipmentId") });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const resource = await getShipmentAccessResource(parsed.data.shipmentId);
  if (!resource) return { status: "error", message: message(t, "not_found") };
  const allowed =
    viewer.role === "ADMIN" || (viewer.role === "VENDOR" && viewer.vendorId === resource.vendorId);
  if (!allowed) return { status: "error", message: message(t, "forbidden") };

  const result = await withdrawAssignment(parsed.data.shipmentId, viewer.userId);
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.assignmentWithdrawn") };
}

export async function adminReassignAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const actor = await requireAdmin();
  const { t } = await getServerI18n();

  const parsed = z
    .object({
      shipmentId: uuid,
      courierId: uuid.optional(),
      companyId: uuid.optional(),
      note: z.string().trim().max(500).optional(),
    })
    .safeParse({
      shipmentId: formData.get("shipmentId"),
      courierId: (formData.get("courierId") as string) || undefined,
      companyId: (formData.get("companyId") as string) || undefined,
      note: (formData.get("note") as string) || undefined,
    });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const result = await reassignShipment(
    parsed.data.shipmentId,
    parsed.data.courierId ?? null,
    parsed.data.companyId ?? null,
    actor.id,
    parsed.data.note,
  );
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.assigned") };
}

export async function expireAssignmentsAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  void formData;
  const { t } = await getServerI18n();
  await requireAdmin();
  const count = await expireDueAssignments();
  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.expiredCount", { count }) };
}

// ---------------------------------------------------------------- courier onboarding

const courierProfileSchema = z.object({
  legalName: z.string().trim().min(3).max(160),
  phone: z.string().trim().min(7).max(20),
  region: z.string().trim().min(2).max(80),
  district: z.string().trim().min(2).max(80),
  residentialAddress: z.string().trim().max(400).optional(),
  experienceNote: z.string().trim().max(1000).optional(),
});

export async function updateCourierProfileAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { actor, courierId } = await requireCourier("/courier");
  const { t } = await getServerI18n();

  const parsed = courierProfileSchema.safeParse({
    legalName: formData.get("legalName"),
    phone: formData.get("phone"),
    region: formData.get("region"),
    district: formData.get("district"),
    residentialAddress: (formData.get("residentialAddress") as string) || undefined,
    experienceNote: (formData.get("experienceNote") as string) || undefined,
  });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const result = await updateCourierProfile(courierId, actor.id, parsed.data);
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.profileUpdated") };
}

export async function setAvailabilityAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { actor, courierId } = await requireApprovedCourier("/courier");
  const { t } = await getServerI18n();

  const parsed = z
    .object({ availability: z.enum(["OFFLINE", "ONLINE", "ON_DELIVERY"]) })
    .safeParse({ availability: formData.get("availability") });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const result = await setCourierAvailability(
    courierId,
    actor.id,
    parsed.data.availability as CourierAvailability,
  );
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.availabilityUpdated") };
}

export async function resubmitCourierApplicationAction(
  _previous: FormState,
  _formData: FormData,
): Promise<FormState> {
  void _previous;
  void _formData;
  const { actor, courierId } = await requireCourier("/courier");
  const { t } = await getServerI18n();

  const result = await resubmitCourierApplication(courierId, actor.id);
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.resubmitted") };
}

export async function uploadCourierDocumentAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { actor, courierId } = await requireCourier("/courier/documents");
  const { t } = await getServerI18n();
  const db = getDatabase();
  if (
    !consumeRateLimits([
      { key: `document-upload:${actor.id}`, rule: AUTH_RATE_LIMITS.documentUploadByUser },
    ])
  ) {
    return { status: "error", message: message(t, "rate_limited") };
  }

  const parsed = z
    .object({
      type: z.enum([
        "PROFILE_PHOTO",
        "NATIONAL_ID",
        "NIDA_CARD",
        "DRIVING_LICENCE",
        "PASSPORT",
        "VEHICLE_PHOTO",
        "VEHICLE_REGISTRATION",
        "OTHER",
      ]),
    })
    .safeParse({ type: formData.get("type") });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { status: "error", message: t("delivery.errors.empty_file") };
  }

  const application = await db.courierApplication.findFirst({
    where: { courierId },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  if (!application) return { status: "error", message: t("delivery.errors.no_application") };

  const bytes = new Uint8Array(await file.arrayBuffer());
  const result = await uploadDocument({
    ownerId: { courierApplicationId: application.id },
    type: parsed.data.type,
    filename: file.name,
    bytes,
    contentType: file.type,
    capturedById: actor.id,
  });
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.documentUploaded") };
}

/**
 * Manual identity verification: National ID front, National ID back and a live
 * selfie, submitted together for an administrator to read. Nothing here decides
 * whether the courier is approved; that stays a separate review.
 */
export async function submitIdentityVerificationAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { actor, courierId } = await requireCourier("/courier/identity");
  const { t } = await getServerI18n();
  const db = getDatabase();
  if (
    !consumeRateLimits([
      { key: `identity-submit:${actor.id}`, rule: AUTH_RATE_LIMITS.identitySubmitByUser },
    ])
  ) {
    return { status: "error", message: message(t, "rate_limited") };
  }

  const parsed = z
    .object({ confirmed: z.literal("true") })
    .safeParse({ confirmed: (formData.get("confirmed") as string) || "false" });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const files: IdentityUploadFile[] = [];
  for (const slot of IDENTITY_UPLOAD_FIELDS) {
    const file = formData.get(slot.field);
    if (!(file instanceof File) || file.size === 0) {
      return { status: "error", message: t("delivery.errors.identity_slots_required") };
    }
    if (file.size > IDENTITY_DOCUMENT_MAX_BYTES) {
      return { status: "error", message: t("delivery.errors.identity_file_too_large") };
    }
    files.push({
      type: slot.type,
      filename: file.name,
      contentType: file.type,
      bytes: new Uint8Array(await file.arrayBuffer()),
    });
  }

  // The owning application is read from the database, never taken from the form.
  const application = await db.courierApplication.findFirst({
    where: { courierId },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  if (!application) return { status: "error", message: t("delivery.errors.no_application") };

  const result = await submitIdentityVerification({
    courierId,
    applicationId: application.id,
    actorId: actor.id,
    files,
    maxBytes: IDENTITY_DOCUMENT_MAX_BYTES,
  });
  if (!result.ok) {
    if (result.error === "identity_slots_required") {
      return { status: "error", message: t("delivery.errors.identity_slots_required") };
    }
    return { status: "error", message: message(t, result.error) };
  }

  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.identitySubmitted") };
}

// ---------------------------------------------------------------- two-party handover

const handoverSchema = z.object({
  shipmentId: uuid,
  // Whatever the confirming device measured, or absent — never inferred server-side.
  latitude: z.coerce.number().min(-90).max(90).optional(),
  longitude: z.coerce.number().min(-180).max(180).optional(),
  accuracyMeters: z.coerce.number().int().min(0).max(100_000).optional(),
});

function parseHandover(formData: FormData) {
  return handoverSchema.safeParse({
    shipmentId: formData.get("shipmentId"),
    latitude: (formData.get("latitude") as string) || undefined,
    longitude: (formData.get("longitude") as string) || undefined,
    accuracyMeters: (formData.get("accuracyMeters") as string) || undefined,
  });
}

/**
 * The seller's half of the physical handover. The shipment only leaves
 * `ARRIVED_AT_PICKUP` once the courier records the receiving half too.
 */
export async function confirmSellerHandoverAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { actor } = await requireApprovedVendor("/vendor/deliveries");
  const { t } = await getServerI18n();

  const parsed = parseHandover(formData);
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const result = await confirmPickup({
    shipmentId: parsed.data.shipmentId,
    actorId: actor.id,
    party: "SELLER",
    latitude: parsed.data.latitude,
    longitude: parsed.data.longitude,
    accuracyMeters: parsed.data.accuracyMeters,
  });
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  revalidateDelivery();
  return {
    status: "success",
    message: result.pickedUp
      ? t("delivery.messages.handoverCompleted")
      : t("delivery.messages.handoverRecorded"),
  };
}

/**
 * The courier's half of the physical handover. The unique (shipment, party) row makes a
 * repeated click harmless, and the shipment moves on only when both rows exist.
 */
export async function confirmCourierReceiptAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { actor } = await requireApprovedCourier("/courier");
  const { t } = await getServerI18n();

  const parsed = parseHandover(formData);
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const result = await confirmPickup({
    shipmentId: parsed.data.shipmentId,
    actorId: actor.id,
    party: "COURIER",
    latitude: parsed.data.latitude,
    longitude: parsed.data.longitude,
    accuracyMeters: parsed.data.accuracyMeters,
  });
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  revalidateDelivery();
  return {
    status: "success",
    message: result.pickedUp
      ? t("delivery.messages.handoverCompleted")
      : t("delivery.messages.handoverRecorded"),
  };
}

// ---------------------------------------------------------------- completion proofs

/**
 * The courier asks for the single Delivery Completion code. Eligibility is decided on the
 * server: independent-courier shipments need the arrival at the destination and the fee on
 * record; the code is bound to the order's buyer and mailed only to them.
 */
export async function requestCompletionOtpAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { t } = await getServerI18n();
  const actor = await getSessionActor();
  if (!actor) return { status: "error", message: t("auth.errors.signInRequired") };

  const parsed = z
    .object({ shipmentId: uuid })
    .safeParse({ shipmentId: formData.get("shipmentId") });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const result = await requestCompletionOtp(parsed.data.shipmentId, actor.id);
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  const shipment = await getDatabase().shipment.findUnique({
    where: { id: parsed.data.shipmentId },
    select: {
      shipmentNumber: true,
      recipientEmail: true,
      order: { select: { customer: { select: { email: true } } } },
    },
  });
  if (!shipment) return { status: "error", message: message(t, "not_found") };

  // Bound to the buyer's mailbox, never an address supplied by the courier.
  const email = shipment.recipientEmail ?? shipment.order.customer.email;
  await deliverAccountEmail({
    purpose: "delivery-otp",
    to: email,
    otp: result.otp,
    shipmentNumber: shipment.shipmentNumber,
  });

  logger.info("delivery.otp.requested", {
    shipmentId: parsed.data.shipmentId,
    actorId: actor.id,
    buyerId: result.recipientUserId,
  });
  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.otpSent") };
}

/**
 * The buyer's code is spent here: verified against the exact proof, then the recorded fee is
 * confirmed through that same proof, and only then does the shipment become DELIVERED.
 * Only the assigned courier (or the seller on a seller-delivered shipment) may enter it.
 */
export async function verifyOtpAndCompleteAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { t } = await getServerI18n();
  const actor = await getSessionActor();
  if (!actor) return { status: "error", message: t("auth.errors.signInRequired") };

  const parsed = z
    .object({
      shipmentId: uuid,
      proofId: uuid,
      code: z
        .string()
        .trim()
        .regex(/^\d{6}$/),
    })
    .safeParse({
      shipmentId: formData.get("shipmentId"),
      proofId: formData.get("proofId"),
      code: formData.get("code"),
    });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const db = getDatabase();
  const state = await db.shipment.findUnique({
    where: { id: parsed.data.shipmentId },
    select: {
      id: true,
      status: true,
      providerType: true,
      vendor: { select: { ownerId: true } },
      assignments: {
        where: { isActive: true },
        select: {
          courier: { select: { userId: true } },
          company: { select: { userId: true } },
        },
      },
    },
  });
  if (!state) return { status: "error", message: message(t, "not_found") };

  const assignment = state.assignments[0] ?? null;
  const sellerMayComplete = state.providerType === "SELLER" && state.vendor.ownerId === actor.id;
  const assignedToActor =
    assignment?.courier?.userId === actor.id || assignment?.company?.userId === actor.id;
  if (!sellerMayComplete && !assignedToActor) {
    return { status: "error", message: message(t, "forbidden") };
  }

  const proof = await db.deliveryProof.findUnique({
    where: { id: parsed.data.proofId },
    select: { id: true, shipmentId: true, otpVerifiedAt: true },
  });
  if (!proof || proof.shipmentId !== parsed.data.shipmentId) {
    return { status: "error", message: message(t, "not_found") };
  }

  // The buyer's code is accepted once. A form resubmitted after a later hiccup arrives with
  // the proof already verified, and must be able to finish the job instead of dead-ending on
  // a replay error — the verified proof *is* the buyer's confirmation.
  if (!proof.otpVerifiedAt) {
    const verified = await verifyOtp(parsed.data.proofId, parsed.data.code);
    if (!verified.ok) return { status: "error", message: message(t, verified.error) };
  }

  // The fee record rides the same buyer confirmation: only the exact proof the code verified
  // may confirm it, and the money itself never touches SupplyHub.
  if (state.providerType === "SUPPLYHUB_COURIER") {
    const fee = await confirmDeliveryFeeWithProof({
      shipmentId: parsed.data.shipmentId,
      proofId: parsed.data.proofId,
      actorId: actor.id,
    });
    if (!fee.ok) return { status: "error", message: message(t, fee.error) };
  }

  if (state.status !== "DELIVERED") {
    const result = await transitionShipment({
      shipmentId: parsed.data.shipmentId,
      to: "DELIVERED",
      actorId: actor.id,
      actorRole: actor.role === "VENDOR" ? "SELLER" : "COURIER",
      note: t("delivery.messages.otpVerifiedNote"),
    });
    if (!result.ok) return { status: "error", message: message(t, result.error) };
  }

  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.delivered") };
}

// ---------------------------------------------------------------- delivery fees

/**
 * The courier states which payment methods they accept for the delivery fee. The buyer is
 * shown these beside the expected fee as the payment instructions; the money is paid
 * directly to the delivery person and never through SupplyHub.
 */
export async function setFeeCollectionMethodsAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { t } = await getServerI18n();
  const { actor, courierId } = await requireApprovedCourier("/courier");

  const methods = formData.getAll("methods").map((value) => String(value));
  const normalized = normalizeFeeCollectionMethods(methods);
  if (!normalized) return { status: "error", message: t("common.errors.invalidInput") };

  const result = await setFeeCollectionMethods(courierId, actor.id, normalized);
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.feeMethodsUpdated") };
}

/**
 * The fallback record: what was actually collected, before or without the buyer's code. It
 * always lands PENDING — only the OTP completion path may confirm a fee, and only against
 * the proof the code verified.
 */
export async function recordDeliveryFeeAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { t } = await getServerI18n();
  const { actor, courierId } = await requireApprovedCourier("/courier");

  const parsed = z
    .object({
      shipmentId: uuid,
      actualFee: z.string().trim().regex(FEE_AMOUNT_PATTERN),
      collectionMethod: z.enum(["CASH", "MOBILE_MONEY", "OTHER"]),
      transactionReference: z.string().trim().max(120).optional(),
    })
    .safeParse({
      shipmentId: formData.get("shipmentId"),
      actualFee: formData.get("actualFee"),
      collectionMethod: formData.get("collectionMethod"),
      transactionReference: (formData.get("transactionReference") as string) || undefined,
    });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const result = await recordDeliveryFee({
    actorId: actor.id,
    courierId,
    shipmentId: parsed.data.shipmentId,
    actualFee: parsed.data.actualFee,
    collectionMethod: parsed.data.collectionMethod,
    transactionReference: parsed.data.transactionReference ?? null,
  });
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.feeRecorded") };
}

// ---------------------------------------------------------------- disputes

const disputeSchema = z.object({
  shipmentId: uuid,
  reason: z.string().trim().min(3).max(500),
  detail: z.string().trim().max(2000).optional(),
});

/**
 * The support path for a stuck handover or a disputed fee. The party is derived from the
 * caller's real relationship to the shipment; the form cannot claim one.
 */
export async function openShipmentDisputeAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { t } = await getServerI18n();
  const actor = await getSessionActor();
  if (!actor) return { status: "error", message: t("auth.errors.signInRequired") };

  const parsed = disputeSchema.safeParse({
    shipmentId: formData.get("shipmentId"),
    reason: formData.get("reason"),
    detail: (formData.get("detail") as string) || undefined,
  });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const result = await openShipmentDispute({
    shipmentId: parsed.data.shipmentId,
    actorId: actor.id,
    reason: parsed.data.reason,
    detail: parsed.data.detail ?? null,
  });
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.disputeOpened") };
}

export async function resolveShipmentDisputeAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const admin = await requireAdmin();
  const { t } = await getServerI18n();

  const parsed = z
    .object({
      disputeId: uuid,
      outcome: z.enum(["RESOLVED", "REJECTED", "CLOSED"]),
      resolution: z.string().trim().min(3).max(2000),
    })
    .safeParse({
      disputeId: formData.get("disputeId"),
      outcome: formData.get("outcome"),
      resolution: formData.get("resolution"),
    });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const result = await resolveShipmentDispute({
    disputeId: parsed.data.disputeId,
    adminId: admin.id,
    outcome: parsed.data.outcome,
    resolution: parsed.data.resolution,
  });
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.disputeResolved") };
}

// ---------------------------------------------------------------- seller couriers

/** The two captures the seller records while creating the account. */
const MANAGED_DRIVER_UPLOAD_FIELDS = [
  { field: "selfie", type: "SELFIE" },
  { field: "nationalId", type: "NATIONAL_ID" },
] as const;

const createManagedDriverSchema = (t: Translator) =>
  z.object({
    email: z.string().trim().email().max(255),
    name: z.string().trim().min(2).max(160),
    phone: createPhoneNumberSchema(t),
    legalName: z.string().trim().min(2).max(160),
    nationalIdNumber: z.string().trim().min(3).max(40),
    region: z.string().trim().min(2).max(80),
    district: z.string().trim().min(2).max(80),
    residentialAddress: z.string().trim().max(500).optional(),
    dateOfBirth: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
  });

/**
 * Create the real delivery person account on the seller's word: identity details and
 * the two captures go in now, the driver's password never does. The activation link is
 * the driver's own to open — it is where they accept the association and choose their
 * password.
 */
export async function createManagedDriverAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { actor, vendorId } = await requireApprovedVendor("/vendor/couriers/new");
  const { t } = await getServerI18n();

  const parsed = createManagedDriverSchema(t).safeParse({
    email: formData.get("email"),
    name: formData.get("name"),
    phone: formData.get("phone"),
    legalName: formData.get("legalName"),
    nationalIdNumber: formData.get("nationalIdNumber"),
    region: formData.get("region"),
    district: formData.get("district"),
    residentialAddress: (formData.get("residentialAddress") as string) || undefined,
    dateOfBirth: (formData.get("dateOfBirth") as string) || undefined,
  });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const files: ManagedDriverUploadFile[] = [];
  for (const slot of MANAGED_DRIVER_UPLOAD_FIELDS) {
    const file = formData.get(slot.field);
    if (!(file instanceof File) || file.size === 0) {
      return { status: "error", message: t("delivery.errors.identity_slots_required") };
    }
    if (file.size > IDENTITY_DOCUMENT_MAX_BYTES) {
      return { status: "error", message: t("delivery.errors.identity_file_too_large") };
    }
    files.push({
      type: slot.type,
      filename: file.name,
      contentType: file.type,
      bytes: new Uint8Array(await file.arrayBuffer()),
    });
  }

  const result = await createManagedDriverAccount(vendorId, actor.id, {
    email: parsed.data.email,
    name: parsed.data.name,
    phone: parsed.data.phone,
    legalName: parsed.data.legalName,
    nationalIdNumber: parsed.data.nationalIdNumber,
    region: parsed.data.region,
    district: parsed.data.district,
    residentialAddress: parsed.data.residentialAddress ?? null,
    dateOfBirth: parsed.data.dateOfBirth ? new Date(parsed.data.dateOfBirth) : null,
    files,
  });
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  const vendor = await getDatabase().vendor.findUnique({
    where: { id: vendorId },
    select: { name: true, companyName: true },
  });

  await deliverAccountEmail({
    purpose: "driver-activation",
    to: result.email,
    token: result.token,
    sellerName: vendor?.companyName || vendor?.name || "",
    driverName: parsed.data.legalName,
  });

  revalidateDelivery();
  redirect("/vendor/couriers");
}

/**
 * Mail a fresh activation for an account whose link is still unopened. Issuing the
 * replacement retires the old link, so there is only ever one live activation.
 */
export async function resendDriverActivationAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { actor, vendorId } = await requireApprovedVendor("/vendor/couriers");
  const { t } = await getServerI18n();

  const parsed = z.object({ courierId: uuid }).safeParse({ courierId: formData.get("courierId") });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const result = await resendDriverActivation(vendorId, actor.id, parsed.data.courierId);
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  const vendor = await getDatabase().vendor.findUnique({
    where: { id: vendorId },
    select: { name: true, companyName: true },
  });

  await deliverAccountEmail({
    purpose: "driver-activation",
    to: result.email,
    token: result.token,
    sellerName: vendor?.companyName || vendor?.name || "",
    driverName: result.driverName,
  });

  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.activationResent") };
}

/**
 * Retire an account creation before anyone opened it. The rows and documents stay
 * for the record; the pending association and its links go.
 */
export async function cancelManagedDriverAccountAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { actor, vendorId } = await requireApprovedVendor("/vendor/couriers");
  const { t } = await getServerI18n();

  const parsed = z
    .object({
      courierId: uuid,
      reason: z.string().trim().max(500).optional(),
    })
    .safeParse({
      courierId: formData.get("courierId"),
      reason: (formData.get("reason") as string) || undefined,
    });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const result = await cancelManagedDriverAccount(
    vendorId,
    actor.id,
    parsed.data.courierId,
    parsed.data.reason,
  );
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.accountCancelled") };
}

const activateAccountSchema = (t: Translator) =>
  z
    .object({
      token: z.string().trim().min(20).max(200),
      password: createPasswordField(t),
      confirmPassword: z.string(),
      acknowledged: z.literal("true"),
    })
    .refine((value) => value.password === value.confirmPassword, {
      message: t("validation.passwordsDoNotMatch"),
      path: ["confirmPassword"],
    });

/**
 * Spend the activation link the seller mailed: the password is chosen here by the
 * driver and the acknowledgement is what binds the account to the seller. No
 * session is required — the one-time token is the credential.
 */
export async function activateDriverAccountAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { t } = await getServerI18n();

  const parsed = activateAccountSchema(t).safeParse({
    token: formData.get("token"),
    password: formData.get("password"),
    confirmPassword: formData.get("confirmPassword"),
    acknowledged: (formData.get("acknowledged") as string) || "",
  });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const passwordHash = await hashPassword(parsed.data.password);
  const result = await activateDriverAccount(parsed.data.token, { passwordHash });
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  redirect("/sign-in?activated=1");
}

/**
 * The driver's sign-off on the identity record the seller created for them.
 */
export async function confirmDriverDetailsAction(
  _previous: FormState,
  _formData: FormData,
): Promise<FormState> {
  const { actor } = await requireCourier("/courier/details");
  const { t } = await getServerI18n();

  const result = await confirmDriverIdentityDetails(actor.id);
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.detailsConfirmed") };
}

const updateDriverDetailsSchema = (t: Translator) =>
  z.object({
    phone: createPhoneNumberSchema(t),
    residentialAddress: z.string().trim().max(500).optional(),
    experienceNote: z.string().trim().max(1000).optional(),
    emergencyContactName: z.string().trim().max(160).optional(),
    emergencyContactPhone: z.string().trim().max(24).optional(),
  });

/** Contact and context corrections only — the proven identity fields are not editable here. */
export async function updateDriverDetailsAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { actor } = await requireCourier("/courier/details");
  const { t } = await getServerI18n();

  const parsed = updateDriverDetailsSchema(t).safeParse({
    phone: formData.get("phone"),
    residentialAddress: (formData.get("residentialAddress") as string) || undefined,
    experienceNote: (formData.get("experienceNote") as string) || undefined,
    emergencyContactName: (formData.get("emergencyContactName") as string) || undefined,
    emergencyContactPhone: (formData.get("emergencyContactPhone") as string) || undefined,
  });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const result = await updateManagedDriverDetails(actor.id, {
    phone: parsed.data.phone,
    residentialAddress: parsed.data.residentialAddress ?? null,
    experienceNote: parsed.data.experienceNote ?? null,
    emergencyContactName: parsed.data.emergencyContactName ?? null,
    emergencyContactPhone: parsed.data.emergencyContactPhone ?? null,
  });
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.detailsUpdated") };
}

/**
 * Detach a seller-managed driver without deleting anything. The reason travels with the
 * link row and the audit trail; the driver's account, documents and history stay put.
 */
export async function removeManagedCourierAssociationAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { actor, vendorId } = await requireApprovedVendor("/vendor/deliveries");
  const { t } = await getServerI18n();

  const parsed = z
    .object({
      courierId: uuid,
      reason: z.string().trim().min(3).max(500),
    })
    .safeParse({
      courierId: formData.get("courierId"),
      reason: formData.get("reason"),
    });
  if (!parsed.success) return { status: "error", message: t("delivery.errors.reason_required") };

  const result = await removeManagedCourierAssociation(
    vendorId,
    actor.id,
    parsed.data.courierId,
    parsed.data.reason,
  );
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.courierRemoved") };
}

export async function setManagedCourierStatusAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { actor, vendorId } = await requireApprovedVendor("/vendor/deliveries");
  const { t } = await getServerI18n();

  const parsed = z
    .object({
      courierId: uuid,
      status: z.enum(["APPROVED", "REJECTED", "SUSPENDED", "DEACTIVATED", "PENDING"]),
      note: z.string().trim().max(500).optional(),
    })
    .safeParse({
      courierId: formData.get("courierId"),
      status: formData.get("status"),
      note: (formData.get("note") as string) || undefined,
    });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const result = await setManagedCourierStatus(
    vendorId,
    actor.id,
    parsed.data.courierId,
    parsed.data.status,
    parsed.data.note,
  );
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.courierUpdated") };
}

export async function updateManagedCourierAreaAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { actor, vendorId } = await requireApprovedVendor("/vendor/deliveries");
  const { t } = await getServerI18n();

  const parsed = z
    .object({
      courierId: uuid,
      region: z.string().trim().min(2).max(80),
      district: z.string().trim().min(2).max(80),
    })
    .safeParse({
      courierId: formData.get("courierId"),
      region: formData.get("region"),
      district: formData.get("district"),
    });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const result = await updateManagedCourierServiceArea(vendorId, actor.id, parsed.data.courierId, {
    region: parsed.data.region,
    district: parsed.data.district,
  });
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.serviceAreaUpdated") };
}

export async function setManagedCourierAvailabilityAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { actor, vendorId } = await requireApprovedVendor("/vendor/deliveries");
  const { t } = await getServerI18n();

  const parsed = z
    .object({ courierId: uuid, availability: z.enum(["OFFLINE", "ONLINE", "ON_DELIVERY"]) })
    .safeParse({
      courierId: formData.get("courierId"),
      availability: formData.get("availability"),
    });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const result = await setManagedCourierAvailability(
    vendorId,
    parsed.data.courierId,
    parsed.data.availability,
    actor.id,
  );
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.availabilityUpdated") };
}

// ---------------------------------------------------------------- company

const companyRegisterSchema = z.object({
  name: z.string().trim().min(2).max(160),
  registrationNumber: z.string().trim().min(2).max(80),
  phone: z.string().trim().min(7).max(20),
  email: z.string().trim().email().max(160),
  addressLine1: z.string().trim().min(3).max(200),
  addressLine2: z.string().trim().max(200).optional(),
  city: z.string().trim().min(2).max(80),
  region: z.string().trim().min(2).max(80),
  district: z.string().trim().max(80).optional(),
  countryCode: z.string().trim().length(2),
  description: z.string().trim().max(2000).optional(),
});

export async function registerCompanyAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const actor = await requireActor("/courier/company/register");
  const { t } = await getServerI18n();

  if (actor.role === "ADMIN" || actor.role === "VENDOR") {
    return { status: "error", message: message(t, "forbidden") };
  }

  const parsed = companyRegisterSchema.safeParse({
    name: formData.get("name"),
    registrationNumber: formData.get("registrationNumber"),
    phone: formData.get("phone"),
    email: formData.get("email"),
    addressLine1: formData.get("addressLine1"),
    addressLine2: (formData.get("addressLine2") as string) || undefined,
    city: formData.get("city"),
    region: formData.get("region"),
    district: (formData.get("district") as string) || undefined,
    countryCode: formData.get("countryCode"),
    description: (formData.get("description") as string) || undefined,
  });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const result = await createDeliveryCompany({ userId: actor.id, ...parsed.data });
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  const db = getDatabase();
  await db.user.update({ where: { id: actor.id }, data: { role: "DELIVERY_COMPANY" } });
  await submitDeliveryCompanyApplication(result.companyId!, actor.id);

  revalidateDelivery();
  redirect("/courier/company");
}

export async function submitCompanyApplicationAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { actor, companyId } = await requireDeliveryCompany("/courier/company");
  const { t } = await getServerI18n();
  void formData;

  const result = await submitDeliveryCompanyApplication(companyId, actor.id);
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.companySubmitted") };
}

const companyProfileSchema = z.object({
  name: z.string().trim().min(2).max(160),
  phone: z.string().trim().min(7).max(20),
  email: z.string().trim().email().max(160),
  addressLine1: z.string().trim().min(3).max(200),
  addressLine2: z.string().trim().max(200).optional(),
  city: z.string().trim().min(2).max(80),
  region: z.string().trim().min(2).max(80),
  district: z.string().trim().max(80).optional(),
  description: z.string().trim().max(2000).optional(),
});

export async function updateCompanyProfileAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { actor, companyId } = await requireApprovedDeliveryCompany("/courier/company");
  const { t } = await getServerI18n();

  const parsed = companyProfileSchema.safeParse({
    name: formData.get("name"),
    phone: formData.get("phone"),
    email: formData.get("email"),
    addressLine1: formData.get("addressLine1"),
    addressLine2: (formData.get("addressLine2") as string) || undefined,
    city: formData.get("city"),
    region: formData.get("region"),
    district: (formData.get("district") as string) || undefined,
    description: (formData.get("description") as string) || undefined,
  });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const result = await updateCompanyProfile(companyId, actor.id, parsed.data);
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.profileUpdated") };
}

export async function inviteDriverAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { actor, companyId } = await requireApprovedDeliveryCompany("/courier/company/drivers");
  const { t } = await getServerI18n();

  const parsed = z.object({ courierId: uuid }).safeParse({ courierId: formData.get("courierId") });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const result = await inviteCompanyDriver(companyId, actor.id, parsed.data.courierId);
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.driverInvited") };
}

export async function setDriverStatusAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { actor, companyId } = await requireApprovedDeliveryCompany("/courier/company/drivers");
  const { t } = await getServerI18n();

  const parsed = z
    .object({
      driverId: uuid,
      status: z.enum(["INVITED", "ACTIVE", "SUSPENDED", "REMOVED"]),
    })
    .safeParse({ driverId: formData.get("driverId"), status: formData.get("status") });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const result = await setCompanyDriverStatus(
    companyId,
    actor.id,
    parsed.data.driverId,
    parsed.data.status,
  );
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.driverUpdated") };
}

const vehicleSchema = z.object({
  type: z.enum(["BICYCLE", "MOTORCYCLE", "CAR", "VAN", "TRUCK", "OTHER"]),
  make: z.string().trim().max(80).optional(),
  model: z.string().trim().max(80).optional(),
  plateNumber: z.string().trim().max(24).optional(),
  countryCode: z.string().trim().length(2),
});

export async function createVehicleAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { actor, companyId } = await requireApprovedDeliveryCompany("/courier/company/vehicles");
  const { t } = await getServerI18n();

  const parsed = vehicleSchema.safeParse({
    type: formData.get("type"),
    make: (formData.get("make") as string) || undefined,
    model: (formData.get("model") as string) || undefined,
    plateNumber: (formData.get("plateNumber") as string) || undefined,
    countryCode: formData.get("countryCode"),
  });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const result = await createCompanyVehicle(companyId, actor.id, parsed.data);
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.vehicleCreated") };
}

export async function updateVehicleAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { actor, companyId } = await requireApprovedDeliveryCompany("/courier/company/vehicles");
  const { t } = await getServerI18n();

  const parsed = z
    .object({
      vehicleId: uuid,
      active: z.enum(["true", "false"]),
    })
    .safeParse({ vehicleId: formData.get("vehicleId"), active: formData.get("active") });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const result = await updateCompanyVehicle(companyId, actor.id, parsed.data.vehicleId, {
    active: parsed.data.active === "true",
  });
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.vehicleUpdated") };
}

export async function assignDriverVehicleAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { actor, companyId } = await requireApprovedDeliveryCompany("/courier/company/vehicles");
  const { t } = await getServerI18n();

  const parsed = z
    .object({ vehicleId: uuid, courierId: z.union([uuid, z.literal("")]) })
    .safeParse({
      vehicleId: formData.get("vehicleId"),
      courierId: formData.get("courierId") ?? "",
    });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const result = await assignDriverToVehicle(
    companyId,
    actor.id,
    parsed.data.vehicleId,
    parsed.data.courierId || null,
  );
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.vehicleAssigned") };
}

export async function setDriverAvailabilityAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { actor, companyId } = await requireApprovedDeliveryCompany("/courier/company/drivers");
  const { t } = await getServerI18n();

  const parsed = z
    .object({
      courierId: uuid,
      availability: z.enum(["OFFLINE", "ONLINE", "ON_DELIVERY"]),
    })
    .safeParse({
      courierId: formData.get("courierId"),
      availability: formData.get("availability"),
    });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const result = await setCompanyDriverAvailability(
    companyId,
    actor.id,
    parsed.data.courierId,
    parsed.data.availability,
  );
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.availabilityUpdated") };
}

export async function assignCompanyAssignmentAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { actor, companyId } = await requireApprovedDeliveryCompany("/courier/company");
  const { t } = await getServerI18n();

  const parsed = z.object({ assignmentId: uuid, courierId: uuid }).safeParse({
    assignmentId: formData.get("assignmentId"),
    courierId: formData.get("courierId"),
  });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const result = await assignCompanyAssignmentToDriver(
    companyId,
    actor.id,
    parsed.data.assignmentId,
    parsed.data.courierId,
  );
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.driverAssigned") };
}

// ---------------------------------------------------------------- admin review

export async function reviewCourierApplicationAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const actor = await requireAdmin();
  const { t } = await getServerI18n();

  const parsed = z
    .object({
      applicationId: uuid,
      decision: z.enum([
        "APPROVED",
        "REJECTED",
        "RESUBMISSION_REQUIRED",
        "SUSPENDED",
        "PENDING_REVIEW",
      ]),
      note: z.string().trim().max(1000).optional(),
      confirm: z.string().optional(),
    })
    .safeParse({
      applicationId: formData.get("applicationId"),
      decision: formData.get("decision"),
      note: (formData.get("note") as string) || undefined,
      confirm: (formData.get("confirm") as string) || undefined,
    });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const result = await reviewCourierApplication(
    parsed.data.applicationId,
    actor.id,
    parsed.data.decision,
    parsed.data.note,
    { confirmed: parsed.data.confirm === "yes" },
  );
  if (!result.ok) {
    if (result.error === "approval_documents_not_approved" && result.blocking) {
      const details = result.blocking
        .map((check) => {
          const state =
            check.outcome === "MISSING"
              ? t("delivery.documentGate.missing")
              : t(`delivery.statuses.document.${check.outcome}`);
          return `${t(`delivery.documentTypes.${check.type}`)} — ${state}`;
        })
        .join(", ");

      return {
        status: "error",
        message: t("delivery.errors.approval_documents_not_approved", { details }),
      };
    }

    return { status: "error", message: message(t, result.error) };
  }

  revalidateDelivery();
  const successKey =
    parsed.data.decision === "APPROVED"
      ? "delivery.messages.applicationApproved"
      : parsed.data.decision === "REJECTED"
        ? "delivery.messages.applicationRejected"
        : parsed.data.decision === "SUSPENDED"
          ? "delivery.messages.applicationSuspended"
          : parsed.data.decision === "PENDING_REVIEW"
            ? "delivery.messages.applicationReturnedToReview"
            : "delivery.messages.applicationChangesRequested";
  return { status: "success", message: t(successKey) };
}

export async function reviewCompanyApplicationAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const actor = await requireAdmin();
  const { t } = await getServerI18n();

  const parsed = z
    .object({
      companyId: uuid,
      decision: z.enum(["APPROVED", "REJECTED", "SUSPENDED", "DEACTIVATED"]),
      note: z.string().trim().max(1000).optional(),
    })
    .safeParse({
      companyId: formData.get("companyId"),
      decision: formData.get("decision"),
      note: (formData.get("note") as string) || undefined,
    });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const result = await reviewDeliveryCompany(
    parsed.data.companyId,
    actor.id,
    parsed.data.decision,
    parsed.data.note,
  );
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.applicationReviewed") };
}

export async function reviewDocumentAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const actor = await requireAdmin();
  const { t } = await getServerI18n();

  const parsed = z
    .object({
      documentId: uuid,
      decision: z.enum(["APPROVED", "REJECTED", "RESUBMISSION_REQUIRED"]),
      note: z.string().trim().max(1000).optional(),
    })
    .safeParse({
      documentId: formData.get("documentId"),
      decision: formData.get("decision"),
      note: (formData.get("note") as string) || undefined,
    });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  const result = await reviewDocument(
    parsed.data.documentId,
    actor.id,
    parsed.data.decision,
    parsed.data.note,
  );
  if (!result.ok) return { status: "error", message: message(t, result.error) };

  revalidateDelivery();
  return { status: "success", message: t("delivery.messages.documentReviewed") };
}

// ---------------------------------------------------------------- quote

export async function requestQuoteAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { t } = await getServerI18n();
  const parsed = z
    .object({
      type: z.enum(["FLAT", "ZONE", "DISTANCE", "FREE", "SELLER_SPECIFIC"]),
      currency: z.string().trim().length(3),
      flatFee: z.coerce.number().min(0).max(99_999_999).optional(),
      distanceKm: z.coerce.number().min(0).max(100_000).optional(),
      zoneBaseFee: z.coerce.number().min(0).max(99_999_999).optional(),
      zonePerKmFee: z.coerce.number().min(0).max(99_999_999).optional(),
      zoneMinFee: z.coerce.number().min(0).max(99_999_999).optional(),
    })
    .safeParse({
      type: formData.get("type"),
      currency: formData.get("currency"),
      flatFee: formData.get("flatFee") || undefined,
      distanceKm: formData.get("distanceKm") || undefined,
      zoneBaseFee: formData.get("zoneBaseFee") || undefined,
      zonePerKmFee: formData.get("zonePerKmFee") || undefined,
      zoneMinFee: formData.get("zoneMinFee") || undefined,
    });
  if (!parsed.success) return { status: "error", message: t("common.errors.invalidInput") };

  try {
    const quote = computeQuote(parsed.data);
    return {
      status: "success",
      message: t("delivery.messages.quoteResult", { fee: quote.fee, currency: quote.currency }),
    };
  } catch {
    return { status: "error", message: message(t, "quoteFailed") };
  }
}

// ---------------------------------------------------------------- document viewer authorization

export async function getAuthorizedDocumentUrlAction(
  documentId: string,
): Promise<{ ok: boolean; url?: string; error?: string }> {
  const viewer = await viewerFor();
  if (!viewer) return { ok: false, error: "unauthorized" };

  const doc = await getDocumentAccess(documentId);
  if (!doc || doc.deletedAt) return { ok: false, error: "not_found" };

  const courier = doc.courierApplication?.courier ?? null;
  const allowed = canReadPrivateDocument(viewer, {
    courierUserId: courier?.userId ?? null,
    companyUserId: doc.company?.userId ?? null,
    courierVendorIds: courier
      ? [courier.vendorId, ...courier.vendorLinks.map((link) => link.vendorId)].filter(
          (id): id is string => id !== null,
        )
      : [],
    courierRegistrationSource: courier?.registrationSource ?? null,
  });
  if (!allowed) return { ok: false, error: "forbidden" };

  return { ok: true, url: `/api/delivery/documents/${documentId}` };
}

function revalidateDelivery(): void {
  revalidatePath("/account");
  revalidatePath("/account/deliveries");
  revalidatePath("/account/deliveries/[shipmentId]", "page");
  revalidatePath("/account/orders");
  revalidatePath("/orders/[orderNumber]", "page");
  revalidatePath("/vendor/couriers");
  revalidatePath("/vendor/deliveries");
  revalidatePath("/vendor/deliveries/[shipmentId]", "page");
  revalidatePath("/courier");
  revalidatePath("/courier/identity");
  revalidatePath("/courier/documents");
  revalidatePath("/courier/register");
  revalidatePath("/courier/register/review");
  revalidatePath("/courier/shipments/[shipmentId]", "page");
  revalidatePath("/courier/company");
  revalidatePath("/courier/company/drivers");
  revalidatePath("/courier/company/vehicles");
  // Revalidate /admin's own layout so every delivery screen under it (including the dynamic
  // applicant detail page) refreshes in place without a manual reload.
  revalidatePath("/admin", "layout");
  revalidatePath("/admin/delivery/couriers/[courierId]", "page");
}
