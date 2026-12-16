import "server-only";

import crypto from "node:crypto";

import { getDatabase } from "@/server/db/client";
import { logger } from "@/lib/logging/logger";
import { auditDelivery } from "@/server/delivery/audit";
import { notifyUser } from "@/server/delivery/notifications";
import { consumeAccountToken, issueAccountToken } from "@/server/auth/account-tokens";
import {
  deletePreparedCourierDocument,
  prepareCourierDocument,
  storePreparedCourierDocument,
  type PreparedCourierDocument,
} from "@/server/delivery/documents";
import {
  evaluateSellerManagedApprovalDocuments,
  type DocumentCheck,
} from "@/server/delivery/document-policy";
import type { Prisma } from "@/generated/prisma/client";
import type {
  CourierAccountStatus,
  CourierAvailability,
  DeliveryDocumentType,
} from "@/generated/prisma/enums";

/**
 * Seller-managed delivery person accounts: the seller creates the account, the driver's
 * activation is the consent that binds it to that seller, the seller decides on it, and
 * removal detaches it.
 *
 * Three rules run through all of it. The stored `registration_source` is authoritative — a
 * seller may only ever touch rows that say `SELLER_MANAGED` *and* carry this vendor as the
 * live ownership pointer, so an independent courier is unreachable from here no matter what a
 * crafted request claims. Consent comes before association: the account and its documents are
 * created up front, but `courier_profiles.vendor_id` is only stamped when the driver opens the
 * one-time activation link and accepts the association — until then the link row alone holds
 * the pending claim. And removal detaches, never deletes — profile, NIDA, selfie, verification
 * history, vehicles, audit trail and delivery history all stay on the row.
 *
 * The seller never creates, sees or sets a password. Activation mints a hashed, expiring,
 * single-use `account_tokens` row and the password is chosen by the driver there.
 */

export type ManagedDriverRefusal =
  | "vendor_not_approved"
  | "user_not_found"
  | "courier_owned_by_another_seller"
  | "courier_is_independent"
  | "already_exists"
  | "cannot_claim_user";

export interface ManagedDriverDetails {
  email: string;
  name: string;
  phone: string;
  legalName: string;
  nationalIdNumber: string;
  region: string;
  district: string;
  residentialAddress?: string | null;
  dateOfBirth?: Date | null;
  experienceNote?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
}

export interface ManagedDriverUploadFile {
  type: DeliveryDocumentType;
  filename: string;
  bytes: Uint8Array;
  contentType: string;
}

/**
 * What a seller-created driver account is judged on: the live selfie and the NIDA
 * document. Licence, vehicle and authorization demands belong to the independent
 * route and must never appear in this one.
 */
const MANAGED_CREATION_SLOTS: readonly DeliveryDocumentType[] = ["SELFIE", "NATIONAL_ID"];

export type CreateManagedDriverOutcome =
  | { ok: true; userId: string; courierId: string; linkId: string; token: string; email: string }
  | { ok: false; error: string };

/**
 * Decide what a submission for this email may do. An independent courier is never
 * claimed. A live association with anybody — this seller or another — is never
 * duplicated or stolen. A user who exists but never held a courier profile may be
 * associated, because the activation link is where they consent to it. A detached
 * seller-managed courier may only be re-created by the seller whose link history
 * already names them: anybody else gets `cannot_claim_user` instead of a silent
 * re-hat.
 */
async function managedAccountPath(
  db: Prisma.TransactionClient | ReturnType<typeof getDatabase>,
  vendorId: string,
  email: string,
): Promise<
  | { path: "create" }
  | { path: "associate" | "relink"; userId: string; courierId?: string }
  | { error: ManagedDriverRefusal }
> {
  const user = await db.user.findUnique({
    where: { email },
    select: {
      id: true,
      courierProfile: {
        select: {
          id: true,
          vendorId: true,
          registrationSource: true,
          vendorLinks: {
            where: { vendorId },
            select: { id: true, status: true },
            take: 1,
          },
        },
      },
    },
  });
  if (!user) return { path: "create" };

  const profile = user.courierProfile;
  if (!profile) return { path: "associate", userId: user.id };

  if (profile.registrationSource === "INDEPENDENT") return { error: "courier_is_independent" };
  if (profile.vendorId && profile.vendorId !== vendorId) {
    return { error: "courier_owned_by_another_seller" };
  }

  const liveLink = await db.courierVendorLink.findFirst({
    where: {
      vendorId,
      courierId: profile.id,
      status: { in: ["ACTIVE", "PENDING_ACTIVATION"] },
    },
    select: { id: true },
  });
  if (profile.vendorId === vendorId || liveLink) return { error: "already_exists" };

  // Detached: only the seller with history for this courier may bring them back.
  return profile.vendorLinks.length > 0
    ? { path: "relink", userId: user.id, courierId: profile.id }
    : { error: "cannot_claim_user" };
}

/**
 * Create the real account, profile, identity pack and pending association for one
 * delivery person — this is account creation, not an invitation record. The driver's
 * password is chosen at activation and no caller can pass one in.
 *
 * Storage convention mirrors `submitIdentityVerification`: every file is validated and
 * addressed before any byte is written, bytes land before the rows, and a failed
 * transaction takes the stored objects with it so nothing is orphaned.
 */
export async function createManagedDriverAccount(
  vendorId: string,
  actorId: string,
  input: ManagedDriverDetails & { files: readonly ManagedDriverUploadFile[] },
): Promise<CreateManagedDriverOutcome> {
  const db = getDatabase();
  const email = input.email.trim().toLowerCase();

  const vendor = await db.vendor.findUnique({
    where: { id: vendorId },
    select: { id: true, status: true },
  });
  if (!vendor || vendor.status !== "APPROVED") return { ok: false, error: "vendor_not_approved" };

  const decision = await managedAccountPath(db, vendorId, email);
  if ("error" in decision) return { ok: false, error: decision.error };

  const slotTypes = [...new Set(input.files.map((file) => file.type))].sort();
  const wanted = [...MANAGED_CREATION_SLOTS].sort();
  if (
    slotTypes.length !== wanted.length ||
    slotTypes.some((type, index) => type !== wanted[index])
  ) {
    return { ok: false, error: "identity_slots_required" };
  }

  const applicationId = crypto.randomUUID();
  const prepared: PreparedCourierDocument[] = [];
  for (const file of input.files) {
    const result = prepareCourierDocument({
      ownerSegment: applicationId,
      type: file.type,
      filename: file.filename,
      bytes: file.bytes,
      contentType: file.contentType,
    });
    if (!result.ok) return { ok: false, error: result.error };
    prepared.push(result.document);
  }

  const stored: PreparedCourierDocument[] = [];
  try {
    for (const document of prepared) {
      await storePreparedCourierDocument(document);
      stored.push(document);
    }

    const account = await db.$transaction(async (tx) => {
      const userId =
        decision.path === "create"
          ? (
              await tx.user.create({
                data: { name: input.name, email, phone: input.phone, passwordHash: null },
                select: { id: true },
              })
            ).id
          : decision.userId;

      let courierId: string;
      if (decision.path === "relink" && decision.courierId) {
        // The seller re-entered the whole identity pack, so the profile follows it and
        // the driver confirms the new record after sign-in. Provenance is never rewritten.
        const updated = await tx.courierProfile.update({
          where: { id: decision.courierId },
          data: {
            legalName: input.legalName,
            phone: input.phone,
            region: input.region,
            district: input.district,
            nationalIdNumber: input.nationalIdNumber,
            residentialAddress: input.residentialAddress ?? undefined,
            dateOfBirth: input.dateOfBirth ?? undefined,
            experienceNote: input.experienceNote ?? undefined,
            emergencyContactName: input.emergencyContactName ?? undefined,
            emergencyContactPhone: input.emergencyContactPhone ?? undefined,
            identityConfirmedAt: null,
          },
          select: { id: true },
        });
        courierId = updated.id;
      } else {
        // `vendor_id` stays null until the driver accepts the association: a pending
        // claim is the link row's job, and consent comes before ownership.
        const profile = await tx.courierProfile.create({
          data: {
            userId,
            vendorId: null,
            registrationSource: "SELLER_MANAGED",
            legalName: input.legalName,
            phone: input.phone,
            region: input.region,
            district: input.district,
            nationalIdNumber: input.nationalIdNumber,
            residentialAddress: input.residentialAddress ?? null,
            dateOfBirth: input.dateOfBirth ?? null,
            experienceNote: input.experienceNote ?? null,
            emergencyContactName: input.emergencyContactName ?? null,
            emergencyContactPhone: input.emergencyContactPhone ?? null,
            status: "PENDING",
            availability: "OFFLINE",
          },
          select: { id: true },
        });
        courierId = profile.id;
      }

      const application = await tx.courierApplication.create({
        data: {
          id: applicationId,
          courierId,
          status: "PENDING_REVIEW",
          submittedAt: new Date(),
          resubmissionCount: 0,
        },
        select: { id: true },
      });

      await tx.courierDocument.createMany({
        data: prepared.map((document) => ({
          courierApplicationId: application.id,
          type: document.type,
          storageKey: document.storageKey,
          contentType: document.contentType,
          byteSize: document.byteSize,
          contentHash: document.contentHash,
          status: "PENDING",
        })),
      });

      const link = await tx.courierVendorLink.create({
        data: {
          vendorId,
          courierId,
          status: "PENDING_ACTIVATION",
          createdById: actorId,
        },
        select: { id: true },
      });

      await auditDelivery(tx, {
        actorId,
        action: "COURIER_ACCOUNT_CREATED",
        targetType: "courier",
        targetId: courierId,
        metadata: {
          vendorId,
          linkId: link.id,
          email,
          registrationSource: "SELLER_MANAGED",
          path: decision.path,
          documentCount: prepared.length,
        },
      });

      return { userId, courierId, linkId: link.id };
    });

    // Issued after the commit: a mint that raced a rollback would mail a live code
    // for an account that does not exist. A lost token is recoverable by resend.
    const token = await issueAccountToken(account.userId, "DRIVER_ACTIVATION");

    logger.info("seller.courier.account_created", {
      vendorId,
      courierId: account.courierId,
      path: decision.path,
    });
    return { ok: true, ...account, token, email };
  } catch (error) {
    for (const document of stored) await deletePreparedCourierDocument(document);
    throw error;
  }
}

export type DriverActivationState = "ready" | "expired" | "used";

export interface DriverActivationView {
  state: DriverActivationState;
  email: string;
  driverName: string;
  sellerName: string;
}

/**
 * What the activation page may show to whoever holds the token: who created the
 * account and for which seller. The token is the only lookup key and nothing about
 * any other account is reachable from here.
 */
export async function findDriverActivation(token: string): Promise<DriverActivationView | null> {
  const record = await getDatabase().accountToken.findUnique({
    where: { tokenHash: hashActivationToken(token) },
    select: {
      purpose: true,
      usedAt: true,
      expiresAt: true,
      user: {
        select: {
          email: true,
          name: true,
          courierProfile: {
            select: {
              legalName: true,
              vendorLinks: {
                where: { status: "PENDING_ACTIVATION" },
                select: { vendor: { select: { name: true, companyName: true } } },
                take: 1,
              },
            },
          },
        },
      },
    },
  });
  if (!record || record.purpose !== "DRIVER_ACTIVATION") return null;

  const link = record.user.courierProfile?.vendorLinks[0] ?? null;
  return {
    state: record.usedAt ? "used" : record.expiresAt.getTime() < Date.now() ? "expired" : "ready",
    email: record.user.email,
    driverName: record.user.courierProfile?.legalName ?? record.user.name,
    sellerName: link ? link.vendor.companyName || link.vendor.name : "",
  };
}

/** Same digest as `account-tokens.ts`, kept local so this module needs no hash import. */
function hashActivationToken(token: string): string {
  return crypto.createHash("sha256").update(token, "utf8").digest("hex");
}

export type ActivateDriverAccountOutcome =
  | { ok: true; userId: string; courierId: string; vendorId: string }
  | { ok: false; error: "activation_invalid" };

/**
 * Spend the activation on behalf of whoever holds the link. The token alone never
 * binds anything: it must be live and unspent, and the claim on the pending link is
 * conditional, so a double-submitted form can only ever bind once. The password is
 * the driver's own — this is the one place it is written. The vendor pointer is
 * stamped here and nowhere else, so association follows consent, and any session
 * opened before activation is invalidated with the sign-in.
 */
export async function activateDriverAccount(
  token: string,
  input: { passwordHash: string },
): Promise<ActivateDriverAccountOutcome> {
  const spent = await consumeAccountToken(token, "DRIVER_ACTIVATION");
  if (!spent) return { ok: false, error: "activation_invalid" };

  const db = getDatabase();
  const profile = await db.courierProfile.findUnique({
    where: { userId: spent.userId },
    select: {
      id: true,
      registrationSource: true,
      vendorLinks: {
        where: { status: "PENDING_ACTIVATION" },
        select: { id: true, vendorId: true, vendor: { select: { ownerId: true } } },
        take: 1,
      },
    },
  });
  const link = profile?.vendorLinks[0] ?? null;
  if (!profile || !link) return { ok: false, error: "activation_invalid" };

  const claimed = Symbol("activation_claimed");
  let result: { courierId: string; vendorId: string; ownerId: string };
  try {
    result = await db.$transaction(async (tx) => {
      const now = new Date();
      await tx.user.update({
        where: { id: spent.userId },
        data: {
          passwordHash: input.passwordHash,
          emailVerifiedAt: now,
          role: "COURIER",
          status: "ACTIVE",
          sessionVersion: { increment: 1 },
        },
      });

      await tx.courierProfile.update({
        where: { id: profile.id },
        data: { vendorId: link.vendorId },
      });

      // Only a row still pending may be spent; the loser of a double submit rolls
      // back the password and role changes with the rest of its transaction.
      const claim = await tx.courierVendorLink.updateMany({
        where: { id: link.id, status: "PENDING_ACTIVATION" },
        data: { status: "ACTIVE", acceptedAt: now, acceptedById: spent.userId },
      });
      if (claim.count === 0) throw claimed;

      await auditDelivery(tx, {
        actorId: spent.userId,
        action: "COURIER_ACCOUNT_ACTIVATED",
        targetType: "courier",
        targetId: profile.id,
        metadata: {
          vendorId: link.vendorId,
          linkId: link.id,
          registrationSource: "SELLER_MANAGED",
          acceptedAt: now.toISOString(),
        },
      });

      return { courierId: profile.id, vendorId: link.vendorId, ownerId: link.vendor.ownerId };
    });
  } catch (error) {
    if (error === claimed) return { ok: false, error: "activation_invalid" };
    throw error;
  }

  await notifyUser({
    userId: result.ownerId,
    type: "managed_courier_account_activated",
    titleKey: "delivery.notifications.managedCourierAccountActivated.title",
    bodyKey: "delivery.notifications.managedCourierAccountActivated.body",
    dedupeKey: `courier-account:${result.courierId}:activated`,
    data: { courierId: result.courierId, vendorId: result.vendorId },
  });

  logger.info("seller.courier.account_activated", {
    vendorId: result.vendorId,
    courierId: result.courierId,
  });
  return { ok: true, userId: spent.userId, courierId: result.courierId, vendorId: result.vendorId };
}

export type ResendDriverActivationOutcome =
  { ok: true; token: string; email: string; driverName: string } | { ok: false; error: string };

/**
 * Mail a fresh activation for an account nobody has opened yet. Issuing a token
 * retires the previous unused one, so a resend can never leave two live links for
 * the same driver, and the old mail dies with the old hash.
 */
export async function resendDriverActivation(
  vendorId: string,
  actorId: string,
  courierId: string,
): Promise<ResendDriverActivationOutcome> {
  const db = getDatabase();

  const courier = await db.courierProfile.findUnique({
    where: { id: courierId },
    select: {
      vendorId: true,
      registrationSource: true,
      legalName: true,
      user: { select: { id: true, email: true } },
      vendorLinks: {
        where: { vendorId, status: "PENDING_ACTIVATION" },
        select: { id: true },
        take: 1,
      },
    },
  });
  if (!courier) return { ok: false, error: "not_found" };
  if (courier.registrationSource !== "SELLER_MANAGED") return { ok: false, error: "not_managed" };
  const link = courier.vendorLinks[0];
  if (!link && courier.vendorId !== vendorId) {
    return { ok: false, error: "forbidden" };
  }
  if (!link) return { ok: false, error: "not_pending_activation" };

  const token = await issueAccountToken(courier.user.id, "DRIVER_ACTIVATION");

  await auditDelivery(db, {
    actorId,
    action: "COURIER_ACTIVATION_RESENT",
    targetType: "courier",
    targetId: courierId,
    metadata: { vendorId, linkId: link.id },
  });

  logger.info("seller.courier.activation_resent", { vendorId, courierId });
  return {
    ok: true,
    token,
    email: courier.user.email,
    driverName: courier.legalName,
  };
}

/**
 * Retire an account creation nobody activated. The rows and documents stay exactly
 * where they are — the seller may re-create the driver, and the audit trail keeps
 * the cancelled attempt — but the pending claim dies and its links die with it, so
 * a link the seller changed their mind about is never redeemable.
 */
export async function cancelManagedDriverAccount(
  vendorId: string,
  actorId: string,
  courierId: string,
  reason?: string,
): Promise<{ ok: boolean; error?: string }> {
  const db = getDatabase();

  const courier = await db.courierProfile.findUnique({
    where: { id: courierId },
    select: {
      userId: true,
      registrationSource: true,
      vendorLinks: {
        where: { vendorId, status: "PENDING_ACTIVATION" },
        select: { id: true },
        take: 1,
      },
    },
  });
  if (!courier) return { ok: false, error: "not_found" };
  if (courier.registrationSource !== "SELLER_MANAGED") return { ok: false, error: "not_managed" };
  const link = courier.vendorLinks[0];
  if (!link) return { ok: false, error: "not_pending_activation" };

  const cancelledAt = new Date();
  await db.$transaction(async (tx) => {
    const claim = await tx.courierVendorLink.updateMany({
      where: { id: link.id, status: "PENDING_ACTIVATION" },
      data: {
        status: "CANCELLED",
        revokedAt: cancelledAt,
        revokedById: actorId,
        removalReason: reason ?? null,
      },
    });
    if (claim.count === 0) return;

    await tx.accountToken.deleteMany({
      where: { userId: courier.userId, purpose: "DRIVER_ACTIVATION", usedAt: null },
    });

    await auditDelivery(tx, {
      actorId,
      action: "COURIER_ACCOUNT_CANCELLED",
      targetType: "courier",
      targetId: courierId,
      metadata: { vendorId, linkId: link.id, reason: reason ?? null },
    });
  });

  logger.info("seller.courier.account_cancelled", { vendorId, courierId });
  return { ok: true };
}

/**
 * The driver's own sign-off on the record the seller entered for them. It stamps the
 * profile, nothing else: the seller's review is a separate step and no approval is
 * implied here.
 */
export async function confirmDriverIdentityDetails(
  userId: string,
): Promise<{ ok: boolean; error?: string; courierId?: string }> {
  const db = getDatabase();
  const profile = await db.courierProfile.findUnique({
    where: { userId },
    select: { id: true, registrationSource: true },
  });
  if (!profile) return { ok: false, error: "not_found" };
  if (profile.registrationSource !== "SELLER_MANAGED") {
    return { ok: false, error: "not_managed" };
  }

  await db.$transaction(async (tx) => {
    await tx.courierProfile.update({
      where: { id: profile.id },
      data: { identityConfirmedAt: new Date() },
    });
    await auditDelivery(tx, {
      actorId: userId,
      action: "USER_UPDATED",
      targetType: "courier",
      targetId: profile.id,
      metadata: { event: "identity_confirmed", registrationSource: "SELLER_MANAGED" },
    });
  });

  logger.info("seller.courier.identity_confirmed", { courierId: profile.id });
  return { ok: true, courierId: profile.id };
}

/**
 * The corrections a driver may make to their own record after sign-in. Contact and
 * context fields only — the legal name, NIDA number and region the seller captured
 * and the documents prove are not editable here.
 */
export interface ManagedDriverDetailPatch {
  phone?: string;
  residentialAddress?: string | null;
  experienceNote?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
}

export async function updateManagedDriverDetails(
  userId: string,
  patch: ManagedDriverDetailPatch,
): Promise<{ ok: boolean; error?: string; courierId?: string }> {
  const db = getDatabase();
  const profile = await db.courierProfile.findUnique({
    where: { userId },
    select: { id: true, registrationSource: true },
  });
  if (!profile) return { ok: false, error: "not_found" };
  if (profile.registrationSource !== "SELLER_MANAGED") {
    return { ok: false, error: "not_managed" };
  }

  await db.courierProfile.update({
    where: { id: profile.id },
    data: {
      ...(patch.phone !== undefined ? { phone: patch.phone } : {}),
      ...(patch.residentialAddress !== undefined
        ? { residentialAddress: patch.residentialAddress }
        : {}),
      ...(patch.experienceNote !== undefined ? { experienceNote: patch.experienceNote } : {}),
      ...(patch.emergencyContactName !== undefined
        ? { emergencyContactName: patch.emergencyContactName }
        : {}),
      ...(patch.emergencyContactPhone !== undefined
        ? { emergencyContactPhone: patch.emergencyContactPhone }
        : {}),
    },
  });

  await auditDelivery(db, {
    actorId: userId,
    action: "COURIER_APPLICATION_SUBMITTED",
    targetType: "courier",
    targetId: profile.id,
    metadata: { event: "driver_details_updated", fields: Object.keys(patch) },
  });

  return { ok: true, courierId: profile.id };
}

/** Shipment states that mean the courier still owes somebody a delivery. */
const OPEN_SHIPMENT_STATUSES = [
  "PENDING",
  "READY_FOR_PICKUP",
  "ASSIGNED",
  "ACCEPTED",
  "ARRIVED_AT_PICKUP",
  "PICKED_UP",
  "IN_TRANSIT",
  "OUT_FOR_DELIVERY",
  "ARRIVED_AT_DESTINATION",
] as const;

/**
 * Detach a seller-managed courier from this vendor without destroying anything. The account,
 * profile, NIDA, selfie, verification history, vehicle records, audit history and delivery
 * history all stay exactly where they are — only the live ownership pointer clears, and the
 * link row keeps the whole story of the association.
 *
 * A courier with deliveries still in flight cannot be detached: nothing here silently deletes
 * or reassigns an active shipment. The provenance stamp stays `SELLER_MANAGED`, so the
 * unattached courier is not silently re-hatted as an independent one whose verification
 * demands they never satisfied.
 */
export async function removeManagedCourierAssociation(
  vendorId: string,
  actorId: string,
  courierId: string,
  reason: string,
): Promise<{ ok: boolean; error?: string; openShipments?: number }> {
  const db = getDatabase();

  const courier = await db.courierProfile.findUnique({
    where: { id: courierId },
    select: { id: true, userId: true, vendorId: true, registrationSource: true },
  });
  if (!courier) return { ok: false, error: "not_found" };
  if (courier.vendorId !== vendorId) return { ok: false, error: "forbidden" };
  if (courier.registrationSource !== "SELLER_MANAGED") {
    return { ok: false, error: "not_managed" };
  }

  // Any live assignment blocks detachment, and so does an unfinished shipment the courier is
  // still attached to — an arrival at the destination is part of the active delivery, not the end of it.
  const openShipments = await db.shipment.count({
    where: {
      OR: [
        {
          status: { in: [...OPEN_SHIPMENT_STATUSES] },
          assignments: { some: { courierId, isActive: true } },
        },
        { assignments: { some: { courierId, isActive: true } } },
      ],
    },
  });
  if (openShipments > 0) return { ok: false, error: "active_assignments", openShipments };

  const removedAt = new Date();
  await db.$transaction(async (tx) => {
    await tx.courierProfile.update({
      where: { id: courierId },
      data: { vendorId: null },
    });

    await tx.courierVendorLink.updateMany({
      where: { courierId, vendorId, status: "ACTIVE" },
      data: { status: "REMOVED", removedAt, removedById: actorId, removalReason: reason },
    });

    await auditDelivery(tx, {
      actorId,
      action: "COURIER_ASSOCIATION_REMOVED",
      targetType: "courier",
      targetId: courierId,
      metadata: { vendorId, registrationSource: "SELLER_MANAGED", reason },
    });
  });

  await notifyUser({
    userId: courier.userId,
    type: "managed_courier_association_removed",
    titleKey: "delivery.notifications.managedCourierAssociationRemoved.title",
    bodyKey: "delivery.notifications.managedCourierAssociationRemoved.body",
    dedupeKey: `courier-association:${courierId}:removed:${removedAt.getTime()}`,
    data: { vendorId, reason },
  });

  logger.info("seller.courier.association_removed", { vendorId, courierId });
  return { ok: true };
}

/**
 * The newest capture of each vetting slot is what the reviewer looked at when they decided;
 * a resubmission leaves the replaced file on the row, so only the newest gets the stamp.
 */
const SELLER_VETTED_TYPES = new Set([
  "SELFIE",
  "NATIONAL_ID",
  "NATIONAL_ID_FRONT",
  "NATIONAL_ID_BACK",
]);

export async function stampSellerManagedDocuments(
  tx: Prisma.TransactionClient,
  applicationId: string,
  reviewerId: string,
  reviewedAt: Date,
): Promise<void> {
  const documents = await tx.courierDocument.findMany({
    where: { courierApplicationId: applicationId, deletedAt: null },
    orderBy: { createdAt: "asc" },
    select: { id: true, type: true, status: true },
  });

  const newest = new Map<string, { id: string; status: string }>();
  for (const document of documents) {
    if (!SELLER_VETTED_TYPES.has(document.type)) continue;
    newest.set(document.type, { id: document.id, status: document.status });
  }

  for (const document of newest.values()) {
    if (document.status === "APPROVED") continue;
    await tx.courierDocument.update({
      where: { id: document.id },
      data: { status: "APPROVED", reviewedAt, reviewedById: reviewerId },
    });
  }
}

export type ManagedCourierDecision =
  Extract<CourierAccountStatus, "APPROVED" | "SUSPENDED" | "DEACTIVATED" | "PENDING"> | "REJECTED";

/**
 * The owning seller's decision on their own driver. The vendor scope check and the
 * registration-source check are both load-bearing: together they make it impossible for a
 * seller to reach an independent courier — or another seller's driver — even with a crafted
 * request naming the courier id directly.
 *
 * Approval is gated on the seller-managed vetting set (NIDA + live selfie) and, when it
 * passes, the captures the seller decided against are stamped approved under the seller's id.
 * It is also gated on the driver having activated: an association the driver never accepted
 * is not one a seller may approve on their behalf. Rejection requires a reason the driver can
 * act on. An administrator's equivalent for independent applications is
 * `reviewCourierApplication` — deliberately a different function, so no approval action can
 * forget which registration source it is deciding.
 */
export async function setManagedCourierStatus(
  vendorId: string,
  actorId: string,
  courierId: string,
  status: ManagedCourierDecision,
  note?: string,
): Promise<{ ok: boolean; error?: string; blocking?: DocumentCheck[] }> {
  const db = getDatabase();
  const courier = await db.courierProfile.findUnique({
    where: { id: courierId },
    select: {
      id: true,
      userId: true,
      vendorId: true,
      registrationSource: true,
      vendorLinks: {
        where: { vendorId, status: "ACTIVE" },
        select: { id: true },
        take: 1,
      },
    },
  });
  if (!courier) return { ok: false, error: "not_found" };
  if (courier.vendorId !== vendorId) return { ok: false, error: "forbidden" };
  if (courier.registrationSource !== "SELLER_MANAGED") {
    return { ok: false, error: "not_managed" };
  }

  if (status === "REJECTED" && !(note && note.trim().length > 0)) {
    return { ok: false, error: "rejection_reason_required" };
  }

  if (status === "APPROVED" && courier.vendorLinks.length === 0) {
    return { ok: false, error: "not_activated" };
  }

  const application = await db.courierApplication.findFirst({
    where: { courierId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      documents: {
        where: { deletedAt: null },
        orderBy: { createdAt: "asc" },
        select: { type: true, status: true, createdAt: true },
      },
    },
  });

  if (status === "APPROVED") {
    const readiness = evaluateSellerManagedApprovalDocuments({
      documents: application?.documents ?? [],
    });
    if (!readiness.ready) {
      return { ok: false, error: "approval_documents_not_ready", blocking: readiness.blocking };
    }
  }

  const now = new Date();
  await db.$transaction(async (tx) => {
    await tx.courierProfile.update({
      where: { id: courierId },
      data: {
        status,
        approvedAt: status === "APPROVED" ? now : undefined,
        suspendedAt: status === "SUSPENDED" ? now : undefined,
        suspensionReason: status === "SUSPENDED" ? (note ?? null) : undefined,
        deactivatedAt: status === "DEACTIVATED" ? now : undefined,
      },
    });

    // Keep the application record in step with the profile.
    if (application) {
      await tx.courierApplication.update({
        where: { id: application.id },
        data: {
          status:
            status === "APPROVED"
              ? "APPROVED"
              : status === "SUSPENDED"
                ? "SUSPENDED"
                : status === "DEACTIVATED"
                  ? "DEACTIVATED"
                  : status === "REJECTED"
                    ? "REJECTED"
                    : "PENDING_REVIEW",
          reviewedAt: now,
          reviewedById: actorId,
          reviewNote: note ?? null,
          ...(status === "REJECTED" ? { rejectionReason: note ?? null } : {}),
        },
      });
    }

    if (status === "APPROVED" && application) {
      await stampSellerManagedDocuments(tx, application.id, actorId, now);
    }

    await auditDelivery(tx, {
      actorId,
      action:
        status === "APPROVED"
          ? "COURIER_APPROVED"
          : status === "SUSPENDED"
            ? "COURIER_SUSPENDED"
            : status === "DEACTIVATED"
              ? "COURIER_DEACTIVATED"
              : status === "REJECTED"
                ? "COURIER_REJECTED"
                : "COURIER_RESUBMISSION_REQUESTED",
      targetType: "courier",
      targetId: courierId,
      metadata: { vendorId, registrationSource: "SELLER_MANAGED", status, note: note ?? null },
    });
  });

  if (
    status === "APPROVED" ||
    status === "REJECTED" ||
    status === "SUSPENDED" ||
    status === "DEACTIVATED" ||
    status === "PENDING"
  ) {
    const messageKey =
      status === "APPROVED"
        ? "courierApplicationApproved"
        : status === "REJECTED"
          ? "courierApplicationRejected"
          : status === "SUSPENDED"
            ? "courierApplicationSuspended"
            : status === "DEACTIVATED"
              ? "courierApplicationDeactivated"
              : "courierApplicationPending";
    await notifyUser({
      userId: courier.userId,
      type: `courier_application_${status.toLowerCase()}`,
      titleKey: `delivery.notifications.${messageKey}.title`,
      bodyKey: `delivery.notifications.${messageKey}.body`,
      dedupeKey: `courier-application:${application?.id ?? courierId}:${status}:${now.getTime()}`,
      data: { applicationId: application?.id ?? null, ...(note ? { note } : {}) },
    });
  }

  logger.info("seller.courier.status_set", { vendorId, courierId, status });
  return { ok: true };
}

export async function updateManagedCourierServiceArea(
  vendorId: string,
  actorId: string,
  courierId: string,
  input: { region: string; district: string },
): Promise<{ ok: boolean; error?: string }> {
  const db = getDatabase();
  const courier = await db.courierProfile.findUnique({
    where: { id: courierId },
    select: { vendorId: true },
  });
  if (!courier) return { ok: false, error: "not_found" };
  if (courier.vendorId !== vendorId) return { ok: false, error: "forbidden" };

  await db.$transaction(async (tx) => {
    await tx.courierProfile.update({
      where: { id: courierId },
      data: { region: input.region, district: input.district },
    });
    await auditDelivery(tx, {
      actorId,
      action: "DELIVERY_ZONE_UPDATED",
      targetType: "courier",
      targetId: courierId,
      metadata: {
        vendorId,
        event: "service_area_updated",
        region: input.region,
        district: input.district,
      },
    });
  });

  return { ok: true };
}

export async function setManagedCourierAvailability(
  vendorId: string,
  courierId: string,
  availability: CourierAvailability,
  actorId: string | null = null,
): Promise<{ ok: boolean; error?: string }> {
  const db = getDatabase();
  const courier = await db.courierProfile.findUnique({
    where: { id: courierId },
    select: { vendorId: true },
  });
  if (!courier) return { ok: false, error: "not_found" };
  if (courier.vendorId !== vendorId) return { ok: false, error: "forbidden" };

  await db.$transaction(async (tx) => {
    await tx.courierProfile.update({ where: { id: courierId }, data: { availability } });
    await auditDelivery(tx, {
      actorId,
      action: "USER_UPDATED",
      targetType: "courier",
      targetId: courierId,
      metadata: { event: "availability_changed", vendorId, availability },
    });
  });

  return { ok: true };
}
