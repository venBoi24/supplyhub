import "server-only";

import { getDatabase } from "@/server/db/client";
import { logger } from "@/lib/logging/logger";
import { auditDelivery } from "@/server/delivery/audit";
import { recordRegistrationAcceptance } from "@/server/legal/acceptance";
import { notifyAdmins, notifyUser } from "@/server/delivery/notifications";
import type { PreparedCourierDocument } from "@/server/delivery/documents";
import { evaluateApprovalForSource, type DocumentCheck } from "@/server/delivery/document-policy";
import { stampSellerManagedDocuments } from "@/server/delivery/seller-couriers";
import type { CourierAvailability, VehicleType } from "@/generated/prisma/enums";

export interface CourierRegistrationInput {
  userId: string;
  legalName: string;
  phone: string;
  region: string;
  district: string;
  vendorId?: string | null; // null = independent courier
}

export async function createCourierProfile(
  input: CourierRegistrationInput,
): Promise<{ ok: boolean; courierId?: string; error?: string }> {
  const db = getDatabase();

  const existing = await db.courierProfile.findUnique({ where: { userId: input.userId } });
  if (existing) return { ok: false, error: "already_exists" };

  if (input.vendorId) {
    const vendor = await db.vendor.findUnique({
      where: { id: input.vendorId },
      select: { id: true, status: true },
    });
    if (!vendor || vendor.status !== "APPROVED") {
      return { ok: false, error: "vendor_not_approved" };
    }
  }

  const profile = await db.courierProfile.create({
    data: {
      userId: input.userId,
      legalName: input.legalName,
      phone: input.phone,
      region: input.region,
      district: input.district,
      vendorId: input.vendorId ?? null,
      // Stored explicitly, never inferred from the vendor pointer later: a detached
      // seller-managed courier keeps their provenance even when `vendor_id` is null.
      registrationSource: input.vendorId ? "SELLER_MANAGED" : "INDEPENDENT",
      status: "PENDING",
      availability: "OFFLINE",
    },
  });

  await db.courierApplication.create({
    data: {
      courierId: profile.id,
      status: "DRAFT",
      resubmissionCount: 0,
    },
  });

  logger.info("courier.registered", {
    courierId: profile.id,
    userId: input.userId,
    vendorId: input.vendorId,
  });
  return { ok: true, courierId: profile.id };
}

export interface CreateCourierAccountInput {
  userId: string;
  /**
   * Caller generates this before upload so the private storage prefix already
   * matches the row that will be inserted below. Reusing it here keeps
   * `courier-documents/<applicationId>/...` resolvable to a real application,
   * the same way the courier dashboard uploader addresses its documents.
   */
  applicationId: string;
  name: string;
  email: string;
  phone: string;
  passwordHash: string;
  legalName: string;
  dateOfBirth?: Date | null;
  residentialAddress: string;
  region: string;
  district: string;
  experienceNote?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  nationalIdNumber?: string | null;
  licenceNumber?: string | null;
  licenceClass?: string | null;
  availabilityPreference?: string | null;
  serviceAreas?: readonly CourierServiceAreaInput[];
  vehicle: {
    type: VehicleType;
    make?: string | null;
    model?: string | null;
    plateNumber?: string | null;
    capacityKg?: number | null;
    countryCode: string;
  };
  documents: readonly PreparedCourierDocument[];
}

export interface CourierServiceAreaInput {
  region: string;
  district?: string | null;
}

/**
 * One area per line, "Region" or "Region, District". Anything that cannot be
 * stored in the columns is reported instead of silently dropped.
 */
export function parseCourierServiceAreas(
  value: string | null | undefined,
): { ok: true; areas: CourierServiceAreaInput[] } | { ok: false; error: string } {
  const lines = (value ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length > 10) return { ok: false, error: "too_many_areas" };

  const areas: CourierServiceAreaInput[] = [];
  for (const line of lines) {
    const [region = "", district = ""] = line.split(",").map((part) => part.trim());
    if (region.length < 2 || region.length > 80) return { ok: false, error: "region_invalid" };
    if (district.length > 80) return { ok: false, error: "district_invalid" };
    areas.push({ region, district: district.length > 0 ? district : null });
  }

  return { ok: true, areas };
}

/** Region+district pairs are unique per courier; the first occurrence wins. */
function dedupeServiceAreas(areas: readonly CourierServiceAreaInput[]): CourierServiceAreaInput[] {
  const seen = new Set<string>();
  const result: CourierServiceAreaInput[] = [];

  for (const area of areas) {
    const key = `${area.region.toLowerCase()}|${(area.district ?? "").toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ region: area.region, district: area.district ?? null });
  }

  return result;
}

/**
 * Tell the right reviewer that an application is waiting. An independent application goes to
 * every active administrator — only an administrator may approve one. A seller-managed
 * application goes to the owning seller, because their driver is theirs to approve and the
 * review team is not required to touch it. Called after the submission commits, with the
 * timestamp that row was stamped so a genuine later submission is not swallowed by the
 * earlier dedupe key.
 */
async function announceReviewRequest(
  applicationId: string,
  courierId: string,
  submittedAt: Date,
): Promise<void> {
  const profile = await getDatabase().courierProfile.findUnique({
    where: { id: courierId },
    select: { registrationSource: true, vendor: { select: { ownerId: true } } },
  });

  if (profile?.registrationSource === "SELLER_MANAGED" && profile.vendor) {
    await notifyUser({
      userId: profile.vendor.ownerId,
      type: "managed_courier_application_needs_review",
      titleKey: "delivery.notifications.managedCourierNeedsReview.title",
      bodyKey: "delivery.notifications.managedCourierNeedsReview.body",
      dedupeKey: `courier-application:${applicationId}:needs-review:${submittedAt.getTime()}`,
      data: { applicationId, courierId },
    });
    return;
  }

  await notifyAdmins({
    type: "courier_application_needs_review",
    titleKey: "delivery.notifications.courierApplicationNeedsReview.title",
    bodyKey: "delivery.notifications.courierApplicationNeedsReview.body",
    dedupeKey: `courier-application:${applicationId}:needs-review:${submittedAt.getTime()}`,
    data: { applicationId, courierId },
  });
}

/**
 * Create the account, courier profile, submitted application, vehicle and
 * private documents in one transaction. The caller writes document bytes to
 * private storage first and removes them if this transaction fails.
 *
 * Registration never grants approved permissions and never creates a review
 * decision: the application always starts at PENDING_REVIEW.
 */
export async function createCourierAccount(
  input: CreateCourierAccountInput,
): Promise<{ userId: string; courierId: string; applicationId: string }> {
  const db = getDatabase();
  const submittedAt = new Date();

  const account = await db.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        id: input.userId,
        name: input.name,
        email: input.email,
        phone: input.phone,
        passwordHash: input.passwordHash,
        role: "COURIER",
      },
      select: { id: true },
    });

    const profile = await tx.courierProfile.create({
      data: {
        userId: user.id,
        legalName: input.legalName,
        phone: input.phone,
        dateOfBirth: input.dateOfBirth ?? null,
        residentialAddress: input.residentialAddress,
        region: input.region,
        district: input.district,
        experienceNote: input.experienceNote ?? null,
        emergencyContactName: input.emergencyContactName ?? null,
        emergencyContactPhone: input.emergencyContactPhone ?? null,
        nationalIdNumber: input.nationalIdNumber ?? null,
        licenceNumber: input.licenceNumber ?? null,
        licenceClass: input.licenceClass ?? null,
        availabilityPreference: input.availabilityPreference ?? null,
        registrationSource: "INDEPENDENT",
        status: "PENDING",
        availability: "OFFLINE",
        vendorId: null,
      },
      select: { id: true },
    });

    const application = await tx.courierApplication.create({
      data: {
        id: input.applicationId,
        courierId: profile.id,
        status: "PENDING_REVIEW",
        submittedAt,
        resubmissionCount: 0,
      },
      select: { id: true },
    });

    await tx.deliveryVehicle.create({
      data: {
        courierId: profile.id,
        type: input.vehicle.type,
        make: input.vehicle.make ?? null,
        model: input.vehicle.model ?? null,
        plateNumber: input.vehicle.plateNumber ?? null,
        capacityKg: input.vehicle.capacityKg ?? null,
        countryCode: input.vehicle.countryCode,
        active: true,
      },
    });

    const serviceAreas = dedupeServiceAreas(input.serviceAreas ?? []);
    if (serviceAreas.length > 0) {
      await tx.courierServiceArea.createMany({
        data: serviceAreas.map((area) => ({
          courierId: profile.id,
          region: area.region,
          district: area.district ?? null,
        })),
      });
    }

    if (input.documents.length > 0) {
      await tx.courierDocument.createMany({
        data: input.documents.map((document) => ({
          courierApplicationId: application.id,
          companyId: null,
          type: document.type,
          storageKey: document.storageKey,
          contentType: document.contentType,
          byteSize: document.byteSize,
          contentHash: document.contentHash,
          status: "PENDING",
        })),
      });
    }

    await auditDelivery(tx, {
      actorId: user.id,
      action: "COURIER_APPLICATION_SUBMITTED",
      targetType: "courier",
      targetId: profile.id,
      metadata: {
        applicationId: application.id,
        source: "sign_up",
        documentCount: input.documents.length,
      },
    });

    return { userId: user.id, courierId: profile.id, applicationId: application.id };
  });

  await announceReviewRequest(account.applicationId, account.courierId, submittedAt);

  return account;
}

/**
 * The three facts that make someone a delivery partner are written together: the application leaves
 * DRAFT, the account takes the courier role, and the documents that bind that capacity are agreed to.
 * Split across requests, any one of them can succeed on its own — a courier role with a draft
 * application, or an acceptance recorded for someone who never handed anything in.
 *
 * The profile is read inside the transaction and the capacity comes from its own `vendorId`, so a
 * courier employed by a seller is accepted against the seller-managed document rather than the
 * independent one. The notification is deliberately left outside: a write transaction does not wait on
 * email.
 */
/** Prisma raises P2025 when an optimistic `where` no longer matches the row. */
function isRecordNotFound(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2025"
  );
}

export async function submitCourierApplication(
  courierId: string,
  input: { actorId: string; locale: string; affirmed: boolean },
): Promise<{ ok: boolean; error?: string }> {
  const db = getDatabase();
  const submittedAt = new Date();

  const outcome = await db.$transaction(
    async (
      tx,
    ): Promise<
      | { ok: true; applicationId: string }
      | { ok: false; error: "no_application" | "already_submitted" }
    > => {
      const profile = await tx.courierProfile.findUnique({
        where: { id: courierId },
        select: { userId: true, vendorId: true },
      });
      if (!profile || profile.userId !== input.actorId) {
        return { ok: false, error: "no_application" };
      }

      const app = await tx.courierApplication.findFirst({
        where: { courierId },
        orderBy: { createdAt: "desc" },
        select: { id: true, status: true },
      });
      if (!app) return { ok: false, error: "no_application" };

      // Only a draft can be handed in. A second submit (double click, stale tab) must not
      // overwrite a review that already happened or reset the submitted timestamp.
      if (app.status !== "DRAFT") return { ok: false, error: "already_submitted" };

      try {
        await tx.courierApplication.update({
          where: { id: app.id, status: "DRAFT" },
          data: { status: "PENDING_REVIEW", submittedAt },
        });
      } catch (error) {
        if (isRecordNotFound(error)) return { ok: false, error: "already_submitted" };
        throw error;
      }

      await tx.user.update({ where: { id: profile.userId }, data: { role: "COURIER" } });

      await recordRegistrationAcceptance(tx, {
        subjectReference: profile.userId,
        flow: "COURIER_APPLICATION",
        locale: input.locale,
        acceptedAt: submittedAt,
        links: { courierVendorId: profile.vendorId ?? null },
        affirmed: input.affirmed,
      });

      await auditDelivery(tx, {
        actorId: input.actorId,
        action: "COURIER_APPLICATION_SUBMITTED",
        targetType: "courier",
        targetId: courierId,
        metadata: {
          applicationId: app.id,
          source: "onboarding",
          previousStatus: app.status,
          submittedAt: submittedAt.toISOString(),
        },
      });

      return { ok: true, applicationId: app.id };
    },
  );

  if (!outcome.ok) return { ok: false, error: outcome.error };

  await announceReviewRequest(outcome.applicationId, courierId, submittedAt);

  logger.info("courier.application.submitted", {
    courierId,
    applicationId: outcome.applicationId,
  });
  return { ok: true };
}

export async function resubmitCourierApplication(
  courierId: string,
  actorId: string,
): Promise<{ ok: boolean; error?: string }> {
  const db = getDatabase();
  const courier = await db.courierProfile.findUnique({
    where: { id: courierId },
    select: { userId: true, status: true },
  });
  if (!courier) return { ok: false, error: "not_found" };
  if (courier.userId !== actorId) return { ok: false, error: "forbidden" };

  const application = await db.courierApplication.findFirst({
    where: { courierId },
    orderBy: { createdAt: "desc" },
    select: { id: true, status: true, reviewNote: true, rejectionReason: true },
  });
  if (!application) return { ok: false, error: "no_application" };
  if (application.status !== "REJECTED" && application.status !== "RESUBMISSION_REQUIRED") {
    return { ok: false, error: "invalid_state" };
  }

  const submittedAt = new Date();

  await db.$transaction(async (tx) => {
    await tx.courierApplication.update({
      where: { id: application.id },
      data: {
        status: "PENDING_REVIEW",
        submittedAt,
        resubmissionCount: { increment: 1 },
        reviewedAt: null,
        reviewedById: null,
        reviewNote: null,
        rejectionReason: null,
      },
    });

    if (courier.status === "REJECTED") {
      await tx.courierProfile.update({
        where: { id: courierId },
        data: { status: "PENDING" },
      });
    }

    await auditDelivery(tx, {
      actorId,
      action: "COURIER_APPLICATION_SUBMITTED",
      targetType: "courier",
      targetId: courierId,
      metadata: {
        applicationId: application.id,
        source: "resubmission",
        previousStatus: application.status,
        previousReviewNote: application.reviewNote ?? application.rejectionReason ?? null,
      },
    });
  });

  await notifyUser({
    userId: courier.userId,
    type: "courier_application_resubmitted",
    titleKey: "delivery.notifications.courierApplicationResubmitted.title",
    bodyKey: "delivery.notifications.courierApplicationResubmitted.body",
    dedupeKey: `courier-application:${application.id}:resubmitted:${submittedAt.getTime()}`,
    data: { applicationId: application.id },
  });

  await announceReviewRequest(application.id, courierId, submittedAt);

  logger.info("courier.application.resubmitted", {
    courierId,
    applicationId: application.id,
  });
  return { ok: true };
}

/**
 * Each review outcome is a distinct message to the courier, so the copy keys and the
 * stored type both hang off the decision rather than one generic "reviewed" alert.
 */
const REVIEW_NOTIFICATION = {
  APPROVED: "courierApplicationApproved",
  REJECTED: "courierApplicationRejected",
  SUSPENDED: "courierApplicationSuspended",
  RESUBMISSION_REQUIRED: "courierApplicationResubmissionRequired",
  PENDING_REVIEW: "courierApplicationReturnedToReview",
} as const;

type ReviewDecision =
  "APPROVED" | "REJECTED" | "RESUBMISSION_REQUIRED" | "SUSPENDED" | "PENDING_REVIEW";

/**
 * Which application states each decision may act on. A draft has not been handed in, so it is
 * never reviewable; a decision already made cannot be replayed. Approval is final until a
 * suspension, and rejection/resubmission wait for the courier to hand the file back in.
 * `PENDING_REVIEW` is the administrative reversal: it acts only on an approved file, because
 * putting a live courier back in the queue is the one decision that undoes an earlier approval.
 */
const REVIEWABLE_STATUSES: Record<ReviewDecision, readonly string[]> = {
  APPROVED: ["PENDING_REVIEW", "UNDER_REVIEW"],
  REJECTED: ["PENDING_REVIEW", "UNDER_REVIEW"],
  RESUBMISSION_REQUIRED: ["PENDING_REVIEW", "UNDER_REVIEW"],
  SUSPENDED: ["PENDING_REVIEW", "UNDER_REVIEW", "APPROVED"],
  PENDING_REVIEW: ["APPROVED"],
};

export async function reviewCourierApplication(
  applicationId: string,
  reviewerId: string,
  decision: ReviewDecision,
  note?: string,
  options: { confirmed?: boolean } = {},
): Promise<{ ok: boolean; error?: string; blocking?: DocumentCheck[] }> {
  const db = getDatabase();

  if (decision === "REJECTED" && !(note && note.trim().length > 0)) {
    return { ok: false, error: "rejection_reason_required" };
  }

  const app = await db.courierApplication.findUnique({
    where: { id: applicationId },
    include: {
      courier: {
        select: {
          userId: true,
          registrationSource: true,
          verificationSkippedAt: true,
          vehicles: {
            where: { active: true },
            orderBy: { createdAt: "desc" },
            select: { type: true, ownerType: true },
          },
        },
      },
      documents: {
        where: { deletedAt: null },
        orderBy: { createdAt: "asc" },
        select: { type: true, status: true, createdAt: true },
      },
    },
  });
  if (!app) return { ok: false, error: "not_found" };

  // Self-approval guard.
  if (app.courier.userId === reviewerId) {
    return { ok: false, error: "self_approval_forbidden" };
  }

  if (app.status === "DRAFT") {
    return { ok: false, error: "application_not_submitted" };
  }
  if (decision === "APPROVED" && app.status === "APPROVED") {
    return { ok: false, error: "already_approved" };
  }
  if (!REVIEWABLE_STATUSES[decision].includes(app.status)) {
    return { ok: false, error: "invalid_state" };
  }
  // A reversal is never implicit. Sending a working courier back to the queue undoes an
  // earlier approval, so it demands the same explicit confirmation tick that approval does.
  if (decision === "PENDING_REVIEW" && options.confirmed !== true) {
    return { ok: false, error: "reversal_confirmation_required" };
  }

  // Mandatory documents gate approval only. Rejection, suspension and a request
  // for changes stay available precisely so a reviewer can act on a bad file.
  // Which documents are mandatory is decided by the registration source: an independent
  // courier is measured against the full vehicle-and-licence set with every capture already
  // approved, while a seller-managed courier owes the NIDA card and a live selfie and is
  // normally decided by their own seller (this path is the administrator's intervention).
  if (decision === "APPROVED") {
    const sellerManaged = app.courier.registrationSource === "SELLER_MANAGED";
    const readiness = evaluateApprovalForSource({
      registrationSource: app.courier.registrationSource,
      documents: app.documents,
      vehicleType: app.courier.vehicles[0]?.type ?? null,
      ownerType: app.courier.vehicles[0]?.ownerType ?? null,
      // An applicant who explicitly deferred the live selfie was recorded at that moment,
      // with an audit entry, and the slot is reported as SKIPPED rather than missing. The
      // administrator still makes the decision; nothing here approves on its own.
      selfieSkipped: Boolean(app.courier.verificationSkippedAt),
    });
    if (!readiness.ready) {
      return {
        ok: false,
        error: "approval_documents_not_approved",
        blocking: readiness.blocking,
      };
    }

    // The independent route's licence, registration and ownership demands are read off the
    // vehicle row, so without one the checklist would silently skip them.
    if (!sellerManaged && app.courier.vehicles.length === 0) {
      return { ok: false, error: "vehicle_required" };
    }

    // Approval is an explicit decision: the reviewer must tick the confirmation box, so a
    // stray or replayed form post can never open a courier account on its own.
    if (options.confirmed !== true) {
      return { ok: false, error: "approval_confirmation_required" };
    }
  }

  const reviewedAt = new Date();
  try {
    await db.$transaction(async (tx) => {
      // Optimistic guard: the row must still be in the state the guards above judged. If a
      // concurrent decision changed it (double-submit), Prisma raises P2025 and we refuse.
      await tx.courierApplication.update({
        where: { id: applicationId, status: app.status },
        data: {
          status: decision,
          ...(decision === "PENDING_REVIEW"
            ? // No decision stands on a file back in the queue; the audit entry below keeps the
              // one being withdrawn, including who made it and when.
              { reviewedAt: null, reviewedById: null, reviewNote: null, rejectionReason: null }
            : {
                reviewedAt,
                reviewedById: reviewerId,
                reviewNote: note ?? null,
                ...(decision === "REJECTED" ? { rejectionReason: note ?? null } : {}),
              }),
        },
      });

      if (decision === "APPROVED") {
        await tx.courierProfile.update({
          where: { id: app.courierId },
          data: { status: "APPROVED", approvedAt: reviewedAt },
        });
        if (app.courier.registrationSource === "SELLER_MANAGED") {
          await stampSellerManagedDocuments(tx, applicationId, reviewerId, reviewedAt);
        }
      } else if (decision === "REJECTED") {
        await tx.courierProfile.update({
          where: { id: app.courierId },
          data: { status: "REJECTED" },
        });
      } else if (decision === "SUSPENDED") {
        await tx.courierProfile.update({
          where: { id: app.courierId },
          data: { status: "SUSPENDED", suspendedAt: reviewedAt, suspensionReason: note ?? null },
        });
      } else if (decision === "PENDING_REVIEW") {
        // The account stops trading while it waits for a fresh decision. Documents, the
        // identity record and the earlier approval date stay untouched: the reversal is about
        // the decision, not about the evidence. Shipments and earnings are deliberately left
        // alone — cancelling live work is its own decision, made elsewhere.
        await tx.courierProfile.update({
          where: { id: app.courierId },
          data: { status: "PENDING" },
        });
      }

      await auditDelivery(tx, {
        actorId: reviewerId,
        action:
          decision === "APPROVED"
            ? "COURIER_APPROVED"
            : decision === "REJECTED"
              ? "COURIER_REJECTED"
              : decision === "SUSPENDED"
                ? "COURIER_SUSPENDED"
                : decision === "PENDING_REVIEW"
                  ? "COURIER_APPLICATION_REVIEW_STARTED"
                  : "COURIER_RESUBMISSION_REQUESTED",
        targetType: "courier",
        targetId: app.courierId,
        metadata: {
          applicationId,
          decision,
          note: note ?? null,
          registrationSource: app.courier.registrationSource,
          previousStatus: app.status,
          newStatus: decision,
          ...(decision === "PENDING_REVIEW"
            ? {
                previouslyReviewedAt: app.reviewedAt ? app.reviewedAt.toISOString() : null,
                previouslyReviewedById: app.reviewedById ?? null,
                previousNote: app.reviewNote ?? null,
              }
            : {}),
          submittedAt: app.submittedAt ? app.submittedAt.toISOString() : null,
          decidedAt: reviewedAt.toISOString(),
        },
      });
    });
  } catch (error) {
    if (isRecordNotFound(error)) {
      return { ok: false, error: "invalid_state" };
    }
    throw error;
  }

  const messageKey = REVIEW_NOTIFICATION[decision];

  await notifyUser({
    userId: app.courier.userId,
    type: `courier_application_${decision.toLowerCase()}`,
    titleKey: `delivery.notifications.${messageKey}.title`,
    bodyKey: `delivery.notifications.${messageKey}.body`,
    dedupeKey: `courier-application:${applicationId}:${decision}:${reviewedAt.getTime()}`,
    data: { applicationId, ...(note ? { note } : {}) },
  });

  logger.info("courier.application.reviewed", { applicationId, decision, reviewerId });
  return { ok: true };
}

export async function updateCourierProfile(
  courierId: string,
  actorId: string,
  input: {
    legalName?: string;
    phone?: string;
    region?: string;
    district?: string;
    residentialAddress?: string | null;
    experienceNote?: string | null;
  },
): Promise<{ ok: boolean; error?: string }> {
  const db = getDatabase();
  const courier = await db.courierProfile.findUnique({
    where: { id: courierId },
    select: { userId: true },
  });
  if (!courier) return { ok: false, error: "not_found" };
  if (courier.userId !== actorId) return { ok: false, error: "forbidden" };

  await db.courierProfile.update({
    where: { id: courierId },
    data: {
      legalName: input.legalName,
      phone: input.phone,
      region: input.region,
      district: input.district,
      residentialAddress: input.residentialAddress,
      experienceNote: input.experienceNote,
    },
  });

  return { ok: true };
}

export async function setCourierAvailability(
  courierId: string,
  actorId: string,
  availability: CourierAvailability,
): Promise<{ ok: boolean; error?: string }> {
  const db = getDatabase();
  const courier = await db.courierProfile.findUnique({
    where: { id: courierId },
    select: { userId: true, status: true },
  });
  if (!courier) return { ok: false, error: "not_found" };
  if (courier.userId !== actorId) return { ok: false, error: "forbidden" };
  if (courier.status !== "APPROVED") return { ok: false, error: "not_approved" };

  await db.courierProfile.update({ where: { id: courierId }, data: { availability } });
  return { ok: true };
}
