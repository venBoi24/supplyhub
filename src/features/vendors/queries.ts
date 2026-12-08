import "server-only";

import { connection } from "next/server";

import { getDatabase } from "@/server/db/client";
import type {
  DeliveryDocumentStatus,
  DeliveryDocumentType,
  VendorStatus,
} from "@/generated/prisma/enums";
import { DEFAULT_PAGE_SIZE, clampPage, pageOffset } from "@/lib/utils/pagination";

const vendorSummarySelect = {
  id: true,
  name: true,
  companyName: true,
  slug: true,
  description: true,
  monogram: true,
  location: true,
  city: true,
  street: true,
  address: true,
  latitude: true,
  longitude: true,
  discipline: true,
  contactPhone: true,
  businessType: true,
  businessDescription: true,
  additionalInfo: true,
  intendedCategories: true,
  businessLicenceKey: true,
  nidaKey: true,
  registrationCertKey: true,
  verificationStatus: true,
  verifiedAt: true,
  companyCompletedAt: true,
  shopCompletedAt: true,
  verificationSubmittedAt: true,
  departments: { select: { categoryId: true, category: { select: { name: true } } } },
  documents: {
    select: {
      id: true,
      type: true,
      contentType: true,
      byteSize: true,
      status: true,
      reviewNote: true,
      reviewedAt: true,
      createdAt: true,
    },
    where: { deletedAt: null },
    orderBy: { createdAt: "asc" },
  },
  story: true,
  status: true,
  reviewNote: true,
  appealReason: true,
  appealedAt: true,
  appealReviewedAt: true,
  appealReviewNote: true,
  reviewedAt: true,
  createdAt: true,
} as const;

export async function getVendorForOwner(userId: string) {
  return getDatabase().vendor.findUnique({
    where: { ownerId: userId },
    select: vendorSummarySelect,
  });
}

/**
 * The verification wizard's own read: the state machine's columns plus the live captures.
 *
 * `getVendorForOwner` returns the whole public shop profile — story, coordinates, department names,
 * appeal history — because the dashboard and the shop page need it. Step four needs six columns and
 * one list, and it is the page a seller opens on a phone that has just walked away from a desk, so it
 * asks for what it draws. Two round trips instead of the summary's nested four.
 */
export async function getVendorVerificationPack(userId: string) {
  return getDatabase().vendor.findUnique({
    where: { ownerId: userId },
    select: {
      id: true,
      status: true,
      verificationStatus: true,
      verificationSubmittedAt: true,
      documents: {
        select: {
          id: true,
          type: true,
          contentType: true,
          byteSize: true,
          status: true,
          reviewNote: true,
          createdAt: true,
        },
        where: { deletedAt: null },
        orderBy: { createdAt: "asc" },
      },
    },
  });
}

/** One row of the verification list an administrator (or the seller) reviews. */
export type VendorDocumentSummary = {
  id: string;
  type: DeliveryDocumentType;
  contentType: string;
  byteSize: number;
  status: DeliveryDocumentStatus;
  reviewNote: string | null;
  reviewedAt: Date | null;
  createdAt: Date;
};

const onboardingSnapshotSelect = {
  id: true,
  status: true,
  verificationStatus: true,
  name: true,
  slug: true,
  companyName: true,
  companyCompletedAt: true,
  shopCompletedAt: true,
  verificationSubmittedAt: true,
} as const;

/** The minimum the onboarding router needs to decide which step a seller is on. */
export async function getOnboardingSnapshot(ownerId: string) {
  return getDatabase().vendor.findUnique({
    where: { ownerId },
    select: onboardingSnapshotSelect,
  });
}

export async function getVendorById(vendorId: string) {
  return getDatabase().vendor.findUnique({
    where: { id: vendorId },
    select: {
      ...vendorSummarySelect,
      owner: { select: { id: true, name: true, email: true, role: true } },
    },
  });
}

export async function listVendorApplications(input: {
  page: number;
  status?: VendorStatus;
  search?: string;
}) {
  await connection();
  const database = getDatabase();
  const where = {
    ...(input.status ? { status: input.status } : {}),
    ...(input.search
      ? {
          OR: [
            { name: { contains: input.search, mode: "insensitive" as const } },
            { slug: { contains: input.search, mode: "insensitive" as const } },
            { owner: { name: { contains: input.search, mode: "insensitive" as const } } },
            { owner: { email: { contains: input.search, mode: "insensitive" as const } } },
          ],
        }
      : {}),
  };
  const [total, grouped] = await Promise.all([
    database.vendor.count({ where }),
    database.vendor.groupBy({ by: ["status"], _count: { _all: true } }),
  ]);
  const page = clampPage(input.page, total);
  const applications = await database.vendor.findMany({
    where,
    select: {
      ...vendorSummarySelect,
      owner: { select: { id: true, name: true, email: true } },
      // The review panel on this page can ask for one capture to be re-shot, so it needs the
      // pending ids by name. A decided or deleted upload is not offered: only a row the seller can
      // still replace belongs in that list.
      documents: {
        where: { deletedAt: null, status: "PENDING" },
        select: { id: true, type: true },
        orderBy: { createdAt: "asc" },
      },
    },
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    skip: pageOffset(page),
    take: DEFAULT_PAGE_SIZE,
  });
  const counts: Record<VendorStatus, number> = {
    PENDING: 0,
    APPROVED: 0,
    REJECTED: 0,
    SUSPENDED: 0,
    ONBOARDING: 0,
  };
  for (const entry of grouped) counts[entry.status] = entry._count._all;
  return { applications, counts, total, page };
}
