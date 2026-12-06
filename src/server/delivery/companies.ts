import "server-only";

import crypto from "node:crypto";

import { getDatabase } from "@/server/db/client";
import { logger } from "@/lib/logging/logger";
import { auditDelivery } from "@/server/delivery/audit";
import type {
  CompanyDriverStatus,
  CourierAccountStatus,
  CourierAvailability,
  VehicleType,
} from "@/generated/prisma/enums";
export interface CompanyRegistrationInput {
  userId: string;
  name: string;
  registrationNumber: string;
  phone: string;
  email: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  region: string;
  district?: string;
  countryCode: string;
  description?: string;
}

export interface CompanyProfileInput {
  name?: string;
  phone?: string;
  email?: string;
  addressLine1?: string;
  addressLine2?: string | null;
  city?: string;
  region?: string;
  district?: string | null;
  description?: string | null;
}

export function buildCompanySlug(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-+|-+$)/g, "")
    .slice(0, 140);
  const suffix = crypto.randomBytes(3).toString("hex");
  return `${base || "delivery-company"}-${suffix}`;
}

export async function createDeliveryCompany(
  input: CompanyRegistrationInput,
): Promise<{ ok: boolean; companyId?: string; error?: string }> {
  const db = getDatabase();

  const existing = await db.deliveryCompany.findUnique({ where: { userId: input.userId } });
  if (existing) return { ok: false, error: "already_exists" };

  try {
    const company = await db.deliveryCompany.create({
      data: {
        userId: input.userId,
        name: input.name,
        slug: buildCompanySlug(input.name),
        registrationNumber: input.registrationNumber,
        description: input.description ?? null,
        phone: input.phone,
        email: input.email,
        addressLine1: input.addressLine1,
        addressLine2: input.addressLine2 ?? null,
        city: input.city,
        region: input.region,
        district: input.district ?? null,
        countryCode: input.countryCode,
        status: "PENDING",
      },
      select: { id: true },
    });

    logger.info("delivery.company.registered", { companyId: company.id, userId: input.userId });
    return { ok: true, companyId: company.id };
  } catch (error) {
    if (isUniqueViolation(error)) return { ok: false, error: "registration_exists" };
    throw error;
  }
}

export async function submitDeliveryCompanyApplication(
  companyId: string,
  actorId: string,
): Promise<{ ok: boolean; error?: string }> {
  const db = getDatabase();
  const company = await db.deliveryCompany.findUnique({
    where: { id: companyId },
    select: { id: true, userId: true, status: true },
  });
  if (!company) return { ok: false, error: "not_found" };
  if (company.userId !== actorId) return { ok: false, error: "forbidden" };

  await db.$transaction(async (tx) => {
    await tx.deliveryCompany.update({
      where: { id: companyId },
      data: { status: "PENDING", submittedAt: new Date() },
    });
    await auditDelivery(tx, {
      actorId,
      action: "DELIVERY_COMPANY_SUBMITTED",
      targetType: "delivery_company",
      targetId: companyId,
      metadata: { previousStatus: company.status },
    });
  });

  return { ok: true };
}

export async function reviewDeliveryCompany(
  companyId: string,
  reviewerId: string,
  decision: Extract<CourierAccountStatus, "APPROVED" | "REJECTED" | "SUSPENDED" | "DEACTIVATED">,
  note?: string,
): Promise<{ ok: boolean; error?: string }> {
  const db = getDatabase();
  const company = await db.deliveryCompany.findUnique({
    where: { id: companyId },
    select: { id: true, userId: true },
  });
  if (!company) return { ok: false, error: "not_found" };
  if (company.userId === reviewerId) return { ok: false, error: "self_approval_forbidden" };

  const now = new Date();
  await db.$transaction(async (tx) => {
    await tx.deliveryCompany.update({
      where: { id: companyId },
      data: {
        status: decision,
        reviewedAt: now,
        reviewedById: reviewerId,
        reviewNote: note ?? null,
        rejectionReason: decision === "REJECTED" ? (note ?? null) : null,
        approvedAt: decision === "APPROVED" ? now : undefined,
        suspendedAt: decision === "SUSPENDED" ? now : undefined,
        suspensionReason: decision === "SUSPENDED" ? (note ?? null) : undefined,
      },
    });
    await auditDelivery(tx, {
      actorId: reviewerId,
      action:
        decision === "APPROVED"
          ? "DELIVERY_COMPANY_APPROVED"
          : decision === "REJECTED"
            ? "DELIVERY_COMPANY_REJECTED"
            : "DELIVERY_COMPANY_SUSPENDED",
      targetType: "delivery_company",
      targetId: companyId,
      metadata: { decision, note: note ?? null },
    });
  });

  logger.info("delivery.company.reviewed", { companyId, decision, reviewerId });
  return { ok: true };
}

export async function updateCompanyProfile(
  companyId: string,
  actorId: string,
  input: CompanyProfileInput,
): Promise<{ ok: boolean; error?: string }> {
  const db = getDatabase();
  const company = await db.deliveryCompany.findUnique({
    where: { id: companyId },
    select: { userId: true },
  });
  if (!company) return { ok: false, error: "not_found" };
  if (company.userId !== actorId) return { ok: false, error: "forbidden" };

  await db.deliveryCompany.update({
    where: { id: companyId },
    data: {
      name: input.name,
      phone: input.phone,
      email: input.email,
      addressLine1: input.addressLine1,
      addressLine2: input.addressLine2,
      city: input.city,
      region: input.region,
      district: input.district,
      description: input.description,
    },
  });

  return { ok: true };
}

export async function inviteCompanyDriver(
  companyId: string,
  actorId: string,
  courierId: string,
): Promise<{ ok: boolean; driverId?: string; error?: string }> {
  const db = getDatabase();

  const [company, courier] = await Promise.all([
    db.deliveryCompany.findUnique({ where: { id: companyId }, select: { status: true } }),
    db.courierProfile.findUnique({
      where: { id: courierId },
      select: { id: true, status: true, vendorId: true },
    }),
  ]);

  if (!company) return { ok: false, error: "company_not_found" };
  if (company.status !== "APPROVED") return { ok: false, error: "company_not_approved" };
  if (!courier) return { ok: false, error: "courier_not_found" };
  if (courier.status !== "APPROVED") return { ok: false, error: "courier_not_approved" };
  if (courier.vendorId) return { ok: false, error: "courier_is_managed" };

  const driver = await db.$transaction(async (tx) => {
    const link = await tx.deliveryCompanyDriver.upsert({
      where: { companyId_courierId: { companyId, courierId } },
      create: {
        companyId,
        courierId,
        status: "INVITED",
        invitedById: actorId,
      },
      update: {
        status: "INVITED",
        invitedById: actorId,
        invitedAt: new Date(),
        removedAt: null,
      },
    });

    await auditDelivery(tx, {
      actorId,
      action: "DELIVERY_COMPANY_DRIVER_LINKED",
      targetType: "delivery_company_driver",
      targetId: link.id,
      metadata: { companyId, courierId, status: "INVITED" },
    });

    return link;
  });

  return { ok: true, driverId: driver.id };
}

export async function setCompanyDriverStatus(
  companyId: string,
  actorId: string,
  driverId: string,
  status: CompanyDriverStatus,
): Promise<{ ok: boolean; error?: string }> {
  const db = getDatabase();
  const driver = await db.deliveryCompanyDriver.findUnique({
    where: { id: driverId },
    select: { id: true, companyId: true, courierId: true },
  });
  if (!driver) return { ok: false, error: "not_found" };
  if (driver.companyId !== companyId) return { ok: false, error: "forbidden" };

  const now = new Date();
  await db.$transaction(async (tx) => {
    await tx.deliveryCompanyDriver.update({
      where: { id: driverId },
      data: {
        status,
        acceptedAt: status === "ACTIVE" ? now : undefined,
        suspendedAt: status === "SUSPENDED" ? now : undefined,
        removedAt: status === "REMOVED" ? now : undefined,
      },
    });

    // A driver who is no longer active must not keep a vehicle assignment.
    if (status !== "ACTIVE") {
      await tx.deliveryVehicle.updateMany({
        where: { companyId, courierId: driver.courierId },
        data: { courierId: null },
      });
    }

    await auditDelivery(tx, {
      actorId,
      action:
        status === "REMOVED" ? "DELIVERY_COMPANY_DRIVER_REMOVED" : "DELIVERY_COMPANY_DRIVER_LINKED",
      targetType: "delivery_company_driver",
      targetId: driverId,
      metadata: { companyId, courierId: driver.courierId, status },
    });
  });

  return { ok: true };
}

export interface VehicleInput {
  type: VehicleType;
  make?: string;
  model?: string;
  plateNumber?: string;
  countryCode: string;
}

export async function createCompanyVehicle(
  companyId: string,
  actorId: string,
  input: VehicleInput,
): Promise<{ ok: boolean; vehicleId?: string; error?: string }> {
  const db = getDatabase();
  const company = await db.deliveryCompany.findUnique({
    where: { id: companyId },
    select: { status: true },
  });
  if (!company) return { ok: false, error: "company_not_found" };
  if (company.status !== "APPROVED") return { ok: false, error: "company_not_approved" };

  try {
    const vehicle = await db.$transaction(async (tx) => {
      const created = await tx.deliveryVehicle.create({
        data: {
          companyId,
          type: input.type,
          make: input.make ?? null,
          model: input.model ?? null,
          plateNumber: input.plateNumber ?? null,
          countryCode: input.countryCode,
          active: true,
        },
        select: { id: true },
      });

      await auditDelivery(tx, {
        actorId,
        action: "DELIVERY_COMPANY_DRIVER_LINKED",
        targetType: "delivery_vehicle",
        targetId: created.id,
        metadata: { companyId, event: "vehicle_created", type: input.type },
      });

      return created;
    });

    return { ok: true, vehicleId: vehicle.id };
  } catch (error) {
    if (isUniqueViolation(error)) return { ok: false, error: "plate_exists" };
    throw error;
  }
}

export async function updateCompanyVehicle(
  companyId: string,
  actorId: string,
  vehicleId: string,
  input: Partial<VehicleInput> & { active?: boolean },
): Promise<{ ok: boolean; error?: string }> {
  const db = getDatabase();
  const vehicle = await db.deliveryVehicle.findUnique({
    where: { id: vehicleId },
    select: { companyId: true },
  });
  if (!vehicle) return { ok: false, error: "not_found" };
  if (vehicle.companyId !== companyId) return { ok: false, error: "forbidden" };

  await db.deliveryVehicle.update({
    where: { id: vehicleId },
    data: {
      type: input.type,
      make: input.make,
      model: input.model,
      plateNumber: input.plateNumber,
      active: input.active,
    },
  });

  await db.$transaction(async (tx) => {
    await auditDelivery(tx, {
      actorId,
      action: "DELIVERY_COMPANY_DRIVER_LINKED",
      targetType: "delivery_vehicle",
      targetId: vehicleId,
      metadata: { companyId, event: "vehicle_updated" },
    });
  });

  return { ok: true };
}

export async function assignDriverToVehicle(
  companyId: string,
  actorId: string,
  vehicleId: string,
  courierId: string | null,
): Promise<{ ok: boolean; error?: string }> {
  const db = getDatabase();
  const vehicle = await db.deliveryVehicle.findUnique({
    where: { id: vehicleId },
    select: { companyId: true },
  });
  if (!vehicle) return { ok: false, error: "not_found" };
  if (vehicle.companyId !== companyId) return { ok: false, error: "forbidden" };

  if (courierId) {
    const link = await db.deliveryCompanyDriver.findUnique({
      where: { companyId_courierId: { companyId, courierId } },
      select: { status: true },
    });
    if (link?.status !== "ACTIVE") return { ok: false, error: "driver_not_active" };
  }

  await db.deliveryVehicle.update({
    where: { id: vehicleId },
    data: { courierId },
  });

  return { ok: true };
}

export async function setCompanyDriverAvailability(
  companyId: string,
  actorId: string,
  courierId: string,
  availability: CourierAvailability,
): Promise<{ ok: boolean; error?: string }> {
  const db = getDatabase();
  const link = await db.deliveryCompanyDriver.findUnique({
    where: { companyId_courierId: { companyId, courierId } },
    select: { status: true },
  });
  if (link?.status !== "ACTIVE") return { ok: false, error: "driver_not_active" };

  await db.courierProfile.update({
    where: { id: courierId },
    data: { availability },
  });

  return { ok: true };
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2002"
  );
}
