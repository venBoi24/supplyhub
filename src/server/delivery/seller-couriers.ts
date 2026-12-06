import "server-only";

import { getDatabase } from "@/server/db/client";
import { logger } from "@/lib/logging/logger";
import { auditDelivery } from "@/server/delivery/audit";
import type { CourierAccountStatus, CourierAvailability } from "@/generated/prisma/enums";

/**
 * Invite an existing SupplyHub user to be a seller-managed courier. The courier is
 * exclusive to the owning vendor; a courier already attached to another seller (or a
 * company) cannot be claimed.
 */
export async function inviteManagedCourier(
  vendorId: string,
  actorId: string,
  input: { email: string; legalName: string; phone: string; region: string; district: string },
): Promise<{ ok: boolean; courierId?: string; error?: string }> {
  const db = getDatabase();

  const vendor = await db.vendor.findUnique({
    where: { id: vendorId },
    select: { id: true, status: true },
  });
  if (!vendor || vendor.status !== "APPROVED") return { ok: false, error: "vendor_not_approved" };

  const user = await db.user.findUnique({
    where: { email: input.email.toLowerCase() },
    select: { id: true, role: true, courierProfile: { select: { id: true, vendorId: true } } },
  });
  if (!user) return { ok: false, error: "user_not_found" };

  if (user.courierProfile) {
    if (user.courierProfile.vendorId && user.courierProfile.vendorId !== vendorId) {
      return { ok: false, error: "courier_owned_by_another_seller" };
    }
    if (!user.courierProfile.vendorId) {
      // Independent courier cannot be silently converted; keep ownership explicit.
      return { ok: false, error: "courier_is_independent" };
    }
    return { ok: false, error: "already_exists" };
  }

  const profile = await db.$transaction(async (tx) => {
    const created = await tx.courierProfile.create({
      data: {
        userId: user.id,
        vendorId,
        legalName: input.legalName,
        phone: input.phone,
        region: input.region,
        district: input.district,
        status: "PENDING",
        availability: "OFFLINE",
      },
      select: { id: true },
    });

    await tx.courierApplication.create({
      data: { courierId: created.id, status: "DRAFT", resubmissionCount: 0 },
    });

    if (user.role === "CUSTOMER") {
      await tx.user.update({ where: { id: user.id }, data: { role: "COURIER" } });
    }

    await auditDelivery(tx, {
      actorId,
      action: "DELIVERY_COMPANY_DRIVER_LINKED",
      targetType: "courier",
      targetId: created.id,
      metadata: { vendorId, event: "managed_courier_invited" },
    });

    return created;
  });

  logger.info("seller.courier.invited", { vendorId, courierId: profile.id });
  return { ok: true, courierId: profile.id };
}

export async function setManagedCourierStatus(
  vendorId: string,
  actorId: string,
  courierId: string,
  status: Extract<CourierAccountStatus, "APPROVED" | "SUSPENDED" | "DEACTIVATED" | "PENDING">,
  note?: string,
): Promise<{ ok: boolean; error?: string }> {
  const db = getDatabase();
  const courier = await db.courierProfile.findUnique({
    where: { id: courierId },
    select: { id: true, vendorId: true },
  });
  if (!courier) return { ok: false, error: "not_found" };
  if (courier.vendorId !== vendorId) return { ok: false, error: "forbidden" };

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
    const application = await tx.courierApplication.findFirst({
      where: { courierId },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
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
                  : "PENDING_REVIEW",
          reviewedAt: now,
          reviewedById: actorId,
          reviewNote: note ?? null,
        },
      });
    }

    if (status !== "APPROVED") {
      await tx.deliveryCompanyDriver.updateMany({
        where: { courierId, status: "ACTIVE" },
        data: { status: "REMOVED", removedAt: now },
      });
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
              : "COURIER_RESUBMISSION_REQUESTED",
      targetType: "courier",
      targetId: courierId,
      metadata: { vendorId, status, note: note ?? null },
    });
  });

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
      action: "COURIER_APPROVED",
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
): Promise<{ ok: boolean; error?: string }> {
  const db = getDatabase();
  const courier = await db.courierProfile.findUnique({
    where: { id: courierId },
    select: { vendorId: true },
  });
  if (!courier) return { ok: false, error: "not_found" };
  if (courier.vendorId !== vendorId) return { ok: false, error: "forbidden" };

  await db.courierProfile.update({ where: { id: courierId }, data: { availability } });
  return { ok: true };
}
