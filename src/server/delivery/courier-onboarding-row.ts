import "server-only";

import { Prisma } from "@/generated/prisma/client";
import {
  canOpenCourierStep,
  currentCourierOnboardingStep,
  type CourierOnboardingState,
  type CourierOnboardingStep,
} from "@/features/delivery/courier-onboarding";
import {
  courierApplicationLifecycle,
  type CourierLifecycle,
} from "@/features/delivery/courier-status";
import { getDatabase } from "@/server/db/client";
import type {
  CourierAccountStatus,
  CourierApplicationStatus,
  CourierRegistrationSource,
} from "@/generated/prisma/enums";

/**
 * The row every courier registration step reads and writes. It lives here rather than in
 * `features/delivery/courier-onboarding-actions.ts` because that module is a `"use server"` file:
 * every export of it becomes a browser-callable endpoint, and a row loader or a gate predicate has
 * no business being reachable from a client.
 *
 * Ownership is the lookup, not a check — `userId` is always the caller's own id, so no query here
 * can return another courier's application.
 */

export function isCourierUniqueError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

export interface CourierOnboardingRow {
  courierId: string;
  applicationId: string;
  userId: string;
  email: string;
  /** The stored registration source — authoritative, never inferred from `vendor_id`. */
  registrationSource: CourierRegistrationSource;
  legalName: string;
  phone: string;
  region: string;
  district: string;
  dateOfBirth: Date | null;
  residentialAddress: string | null;
  experienceNote: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  nationalIdNumber: string | null;
  licenceNumber: string | null;
  licenceClass: string | null;
  availabilityPreference: string | null;
  profileStatus: string;
  applicationStatus: string;
  /** When the application was handed in, or null while it is still a draft. */
  submittedAt: Date | null;
  reviewedAt: Date | null;
  reviewNote: string | null;
  rejectionReason: string | null;
  verificationSkippedAt: Date | null;
  vehicleCount: number;
  /** The live vehicle, so the vehicle page can show what is already saved instead of an empty form. */
  vehicle: {
    type: string;
    make: string;
    model: string;
    plateNumber: string;
    capacityKg: string;
    countryCode: string;
    ownerType: string | null;
    ownerName: string | null;
  } | null;
  serviceAreaCount: number;
  serviceAreas: Array<{ region: string; district: string | null }>;
  documentTypes: string[];
  /** Every live capture, oldest first, so each slot can report its real server-backed state. */
  documents: Array<{
    id: string;
    type: string;
    status: string;
    contentType: string;
    byteSize: number;
    createdAt: Date;
  }>;
}

export async function loadCourierOnboardingRow(
  userId: string,
): Promise<CourierOnboardingRow | null> {
  const profile = await getDatabase().courierProfile.findUnique({
    where: { userId },
    select: {
      id: true,
      userId: true,
      registrationSource: true,
      legalName: true,
      phone: true,
      region: true,
      district: true,
      dateOfBirth: true,
      residentialAddress: true,
      experienceNote: true,
      emergencyContactName: true,
      emergencyContactPhone: true,
      nationalIdNumber: true,
      licenceNumber: true,
      licenceClass: true,
      availabilityPreference: true,
      verificationSkippedAt: true,
      status: true,
      // `delivery_vehicles` retires a vehicle with `active: false`; there is no deletedAt column.
      vehicles: {
        select: {
          id: true,
          type: true,
          make: true,
          model: true,
          plateNumber: true,
          capacityKg: true,
          countryCode: true,
          ownerType: true,
          ownerName: true,
        },
        where: { active: true },
        orderBy: { createdAt: "desc" },
      },
      serviceAreas: { select: { id: true, region: true, district: true } },
      applications: {
        take: 1,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          status: true,
          submittedAt: true,
          reviewedAt: true,
          reviewNote: true,
          rejectionReason: true,
          documents: {
            where: { deletedAt: null },
            orderBy: { createdAt: "asc" },
            select: {
              id: true,
              type: true,
              status: true,
              contentType: true,
              byteSize: true,
              createdAt: true,
            },
          },
        },
      },
      user: { select: { email: true } },
    },
  });

  if (!profile) return null;

  const application = profile.applications[0] ?? null;

  return {
    courierId: profile.id,
    // A profile without an application row should not exist, but a missing id must never be
    // silently turned into a storage prefix, so the caller decides what to do with null.
    applicationId: application?.id ?? "",
    userId: profile.userId,
    email: profile.user?.email ?? "",
    registrationSource: profile.registrationSource,
    legalName: profile.legalName,
    phone: profile.phone,
    region: profile.region,
    district: profile.district,
    dateOfBirth: profile.dateOfBirth,
    residentialAddress: profile.residentialAddress,
    experienceNote: profile.experienceNote,
    emergencyContactName: profile.emergencyContactName,
    emergencyContactPhone: profile.emergencyContactPhone,
    nationalIdNumber: profile.nationalIdNumber,
    licenceNumber: profile.licenceNumber,
    licenceClass: profile.licenceClass,
    availabilityPreference: profile.availabilityPreference,
    profileStatus: profile.status,
    applicationStatus: application?.status ?? "DRAFT",
    submittedAt: application?.submittedAt ?? null,
    reviewedAt: application?.reviewedAt ?? null,
    reviewNote: application?.reviewNote ?? null,
    rejectionReason: application?.rejectionReason ?? null,
    verificationSkippedAt: profile.verificationSkippedAt,
    vehicleCount: profile.vehicles.length,
    vehicle: liveVehicleOf(profile.vehicles),
    serviceAreaCount: profile.serviceAreas.length,
    serviceAreas: profile.serviceAreas.map((area) => ({
      region: area.region,
      district: area.district,
    })),
    documentTypes: (application?.documents ?? []).map((document) => document.type),
    documents: (application?.documents ?? []).map((document) => ({
      id: document.id,
      type: String(document.type),
      status: String(document.status),
      contentType: document.contentType,
      byteSize: document.byteSize,
      createdAt: document.createdAt,
    })),
  };
}

/** `capacityKg` is a Decimal column; Prisma hands back a string, which is what a form field wants. */
function liveVehicleOf(
  vehicles: Array<{
    type: string;
    make: string | null;
    model: string | null;
    plateNumber: string | null;
    capacityKg: unknown;
    countryCode: string;
    ownerType: string | null;
    ownerName: string | null;
  }>,
): CourierOnboardingRow["vehicle"] {
  const vehicle = vehicles[0];
  if (!vehicle) return null;

  return {
    type: String(vehicle.type),
    make: vehicle.make ?? "",
    model: vehicle.model ?? "",
    plateNumber: vehicle.plateNumber ?? "",
    capacityKg: vehicle.capacityKg == null ? "" : String(vehicle.capacityKg),
    countryCode: vehicle.countryCode,
    ownerType: vehicle.ownerType == null ? null : String(vehicle.ownerType),
    ownerName: vehicle.ownerName,
  };
}

export function courierStateOf(row: CourierOnboardingRow | null): CourierOnboardingState {
  if (!row)
    return {
      profile: null,
      registrationSource: null,
      documentTypes: [],
      vehicle: null,
      vehicleCount: 0,
      serviceAreaCount: 0,
      verificationSkipped: false,
      submitted: false,
    };

  return {
    profile: {
      legalName: row.legalName,
      residentialAddress: row.residentialAddress,
      region: row.region,
      district: row.district,
      nationalIdNumber: row.nationalIdNumber,
      licenceNumber: row.licenceNumber,
      licenceClass: row.licenceClass,
    },
    registrationSource: row.registrationSource,
    documentTypes: row.documentTypes,
    vehicle: row.vehicle
      ? {
          type: row.vehicle.type,
          make: row.vehicle.make,
          model: row.vehicle.model,
          plateNumber: row.vehicle.plateNumber,
          ownerType: row.vehicle.ownerType,
          ownerName: row.vehicle.ownerName,
        }
      : null,
    vehicleCount: row.vehicleCount,
    serviceAreaCount: row.serviceAreaCount,
    verificationSkipped: Boolean(row.verificationSkippedAt),
    submitted: row.applicationStatus !== "DRAFT",
  };
}

/** The row fields are typed as strings for form echoing; the lifecycle reads them as the enums they are. */
export function courierRowLifecycle(row: CourierOnboardingRow): CourierLifecycle {
  return courierApplicationLifecycle(
    row.profileStatus as CourierAccountStatus,
    row.applicationStatus as CourierApplicationStatus,
  );
}

/** Where the courier belongs right now, used by the dispatcher and by every refusal. */
export function courierResumeStep(
  row: CourierOnboardingRow | null,
): CourierOnboardingStep | "review" {
  return currentCourierOnboardingStep(courierStateOf(row));
}

/**
 * Steps are re-decided on every write as well as in the page. A page guard only stops someone
 * typing a URL; this stops a crafted form post. Once an administrator has moved the application out
 * of DRAFT the registration steps close, because the review and identity screens own that life
 * from then on.
 */
export function courierStepGateFailure(
  target: CourierOnboardingStep,
  row: CourierOnboardingRow | null,
): boolean {
  if (!row) return target !== "account";
  if (row.applicationStatus !== "DRAFT") return true;

  return !canOpenCourierStep(target, courierStateOf(row));
}
