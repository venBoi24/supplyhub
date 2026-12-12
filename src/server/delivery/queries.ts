import "server-only";

import { IDENTITY_SLOTS, hasPendingIdentityCapture } from "@/features/delivery/identity-rules";
import type { Prisma } from "@/generated/prisma/client";
import type { DeliveryDocumentType, ShipmentStatus } from "@/generated/prisma/enums";
import { getDatabase } from "@/server/db/client";

const identityReviewTypes: DeliveryDocumentType[] = IDENTITY_SLOTS.map((slot) => slot.type);

const shipmentSummarySelect = {
  id: true,
  shipmentNumber: true,
  trackingNumber: true,
  vendorOrderId: true,
  status: true,
  providerType: true,
  deliveryMethod: true,
  currency: true,
  deliveryFee: true,
  createdAt: true,
  updatedAt: true,
  deliveredAt: true,
  failedAt: true,
  returnedAt: true,
  cancelledAt: true,
  estimatedDeliveryAt: true,
  pickupCity: true,
  dropoffCity: true,
  dropoffRegion: true,
  recipientName: true,
  vendor: { select: { id: true, name: true, slug: true } },
  order: { select: { orderNumber: true } },
  items: {
    select: {
      quantity: true,
      orderItem: { select: { productName: true, sku: true } },
    },
  },
} as const;

const activeAssignmentSelect = {
  where: { isActive: true },
  select: {
    id: true,
    status: true,
    isActive: true,
    createdAt: true,
    expiresAt: true,
    courier: {
      select: { id: true, legalName: true, phone: true, availability: true, vendorId: true },
    },
    company: { select: { id: true, name: true, phone: true } },
  },
} as const;

const buyerVehicleSelect = {
  type: true,
  make: true,
  model: true,
  plateNumber: true,
  countryCode: true,
} as const;

/**
 * Buyer-scoped assignment fields. The extra courier columns exist purely so the tracking page
 * can show who is carrying the parcel and when their position was last stored; they are kept
 * out of `activeAssignmentSelect` because that select is shared with seller, company and admin
 * queues that have no use for location data.
 */
const buyerAssignmentSelect = {
  where: { isActive: true },
  select: {
    id: true,
    status: true,
    isActive: true,
    createdAt: true,
    acceptedAt: true,
    expiresAt: true,
    courier: {
      select: {
        id: true,
        legalName: true,
        phone: true,
        availability: true,
        vendorId: true,
        region: true,
        district: true,
        locationConsentAt: true,
        lastLatitude: true,
        lastLongitude: true,
        lastLocationAt: true,
        vehicles: {
          where: { active: true },
          orderBy: { createdAt: "desc" },
          take: 1,
          select: buyerVehicleSelect,
        },
      },
    },
    company: { select: { id: true, name: true, phone: true } },
  },
} as const;

/** Coordinates and pickup timings stored on the shipment itself, for the buyer tracking view. */
const buyerLocationSelect = {
  readyForPickupAt: true,
  pickedUpAt: true,
  pickupLatitude: true,
  pickupLongitude: true,
  dropoffLatitude: true,
  dropoffLongitude: true,
  vehicle: { select: buyerVehicleSelect },
} as const;

// ---------------------------------------------------------------- buyer

export async function listBuyerShipments(customerId: string) {
  return getDatabase().shipment.findMany({
    where: { order: { customerId } },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: {
      ...shipmentSummarySelect,
      readyForPickupAt: true,
      pickedUpAt: true,
      vehicle: { select: buyerVehicleSelect },
      assignments: buyerAssignmentSelect,
    },
  });
}

/**
 * Shipments that belong to one of the buyer's orders. The `order.customerId` filter is
 * the authorization boundary: a shipment id from another buyer never matches, and the
 * order id is additionally scoped to the same customer.
 */
export async function listBuyerOrderShipments(customerId: string, orderId: string) {
  return getDatabase().shipment.findMany({
    where: { orderId, order: { customerId } },
    orderBy: { createdAt: "asc" },
    select: { ...shipmentSummarySelect, assignments: activeAssignmentSelect },
  });
}

export async function getBuyerShipment(customerId: string, shipmentId: string) {
  return getDatabase().shipment.findFirst({
    where: { id: shipmentId, order: { customerId } },
    select: {
      ...shipmentSummarySelect,
      ...buyerLocationSelect,
      pickupName: true,
      pickupAddressLine1: true,
      pickupAddressLine2: true,
      pickupRegion: true,
      pickupCountryCode: true,
      dropoffAddressLine1: true,
      dropoffAddressLine2: true,
      dropoffPostalCode: true,
      dropoffCountryCode: true,
      deliveryInstructions: true,
      failureReason: true,
      failureNote: true,
      assignments: buyerAssignmentSelect,
      statusHistory: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          fromStatus: true,
          toStatus: true,
          note: true,
          createdAt: true,
        },
      },
      proofs: {
        select: { id: true, type: true, otpVerifiedAt: true, capturedAt: true },
      },
    },
  });
}

// ---------------------------------------------------------------- seller

export interface VendorShipmentFilters {
  /** Free text matched against shipment, tracking, order and recipient references. */
  search?: string;
  statuses?: readonly ShipmentStatus[];
  /** Inclusive lower bound on shipment creation time. */
  from?: Date;
  /** Inclusive upper bound on shipment creation time. */
  to?: Date;
  page?: number;
  pageSize?: number;
}

export const VENDOR_SHIPMENT_PAGE_SIZE = 20;

const assignmentHistorySelect = {
  orderBy: { createdAt: "desc" },
  take: 20,
  select: {
    id: true,
    status: true,
    isActive: true,
    note: true,
    expiresAt: true,
    acceptedAt: true,
    declinedAt: true,
    declineReason: true,
    createdAt: true,
    courier: { select: { id: true, legalName: true, phone: true, vendorId: true } },
    company: { select: { id: true, name: true, phone: true } },
  },
} as const;

/**
 * The seller authorization boundary. Every seller read funnels through this builder so a
 * vendor id supplied by the browser can never widen the result set beyond the session vendor.
 */
export function buildVendorShipmentWhere(
  vendorId: string,
  filters: Pick<VendorShipmentFilters, "search" | "statuses" | "from" | "to"> = {},
): Prisma.ShipmentWhereInput {
  const where: Prisma.ShipmentWhereInput = { vendorId };

  if (filters.statuses && filters.statuses.length > 0) {
    where.status = { in: [...filters.statuses] };
  }

  if (filters.search) {
    const search = filters.search.trim();
    if (search) {
      where.OR = [
        { shipmentNumber: { contains: search, mode: "insensitive" } },
        { trackingNumber: { contains: search, mode: "insensitive" } },
        { order: { orderNumber: { contains: search, mode: "insensitive" } } },
        { recipientName: { contains: search, mode: "insensitive" } },
      ];
    }
  }

  if (filters.from || filters.to) {
    where.createdAt = {
      ...(filters.from ? { gte: filters.from } : {}),
      ...(filters.to ? { lte: filters.to } : {}),
    };
  }

  return where;
}

export function normalizeVendorShipmentPage(page: number | undefined): number {
  return Number.isSafeInteger(page) && page && page > 0 ? page : 1;
}

export async function listVendorShipments(vendorId: string, filters: VendorShipmentFilters = {}) {
  const page = normalizeVendorShipmentPage(filters.page);
  const pageSize = filters.pageSize ?? VENDOR_SHIPMENT_PAGE_SIZE;

  return getDatabase().shipment.findMany({
    where: buildVendorShipmentWhere(vendorId, filters),
    orderBy: { createdAt: "desc" },
    skip: (page - 1) * pageSize,
    take: pageSize,
    select: { ...shipmentSummarySelect, assignments: activeAssignmentSelect },
  });
}

export async function countVendorShipments(
  vendorId: string,
  filters: Pick<VendorShipmentFilters, "search" | "statuses" | "from" | "to"> = {},
) {
  return getDatabase().shipment.count({
    where: buildVendorShipmentWhere(vendorId, filters),
  });
}

export async function getVendorShipment(vendorId: string, shipmentId: string) {
  return getDatabase().shipment.findFirst({
    where: { id: shipmentId, vendorId },
    select: {
      ...shipmentSummarySelect,
      pickupName: true,
      pickupAddressLine1: true,
      pickupAddressLine2: true,
      pickupRegion: true,
      pickupCountryCode: true,
      dropoffAddressLine1: true,
      dropoffAddressLine2: true,
      dropoffPostalCode: true,
      dropoffCountryCode: true,
      recipientPhone: true,
      deliveryInstructions: true,
      failureReason: true,
      failureNote: true,
      failureCount: true,
      packageCount: true,
      weightGrams: true,
      pricingRuleKey: true,
      vendorOrder: { select: { id: true, status: true, subtotal: true, currency: true } },
      assignments: assignmentHistorySelect,
      statusHistory: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          fromStatus: true,
          toStatus: true,
          failureReason: true,
          note: true,
          createdAt: true,
        },
      },
      proofs: {
        orderBy: { createdAt: "desc" },
        take: 5,
        select: {
          id: true,
          type: true,
          otpVerifiedAt: true,
          otpExpiresAt: true,
          capturedAt: true,
        },
      },
    },
  });
}

export async function getVendorDeliveryStats(vendorId: string) {
  const db = getDatabase();
  const [groups, awaitingAssignment] = await Promise.all([
    db.shipment.groupBy({
      by: ["status"],
      where: { vendorId },
      _count: { _all: true },
    }),
    db.shipment.count({
      where: {
        vendorId,
        status: { in: ["PENDING", "READY_FOR_PICKUP", "FAILED"] },
        assignments: { none: { isActive: true } },
      },
    }),
  ]);

  const counts = Object.fromEntries(groups.map((g) => [g.status, g._count._all])) as Record<
    string,
    number
  >;

  const assigned =
    (counts.ASSIGNED ?? 0) + (counts.ACCEPTED ?? 0) + (counts.ARRIVED_AT_PICKUP ?? 0);
  const inTransit =
    (counts.PICKED_UP ?? 0) + (counts.IN_TRANSIT ?? 0) + (counts.OUT_FOR_DELIVERY ?? 0);
  const failed = (counts.FAILED ?? 0) + (counts.CANCELLED ?? 0) + (counts.RETURNED ?? 0);

  return {
    total: groups.reduce((acc, g) => acc + g._count._all, 0),
    pendingFulfillment: counts.PENDING ?? 0,
    awaitingAssignment,
    assigned,
    inTransit,
    delivered: counts.DELIVERED ?? 0,
    failed,
    // Retained for older callers: pending still means "not yet on the road".
    pending: (counts.PENDING ?? 0) + (counts.READY_FOR_PICKUP ?? 0),
    active: assigned + inTransit,
  };
}

export async function listVendorRecentActivity(vendorId: string, take = 8) {
  return getDatabase().shipmentStatusHistory.findMany({
    where: { shipment: { vendorId } },
    orderBy: { createdAt: "desc" },
    take,
    select: {
      id: true,
      fromStatus: true,
      toStatus: true,
      failureReason: true,
      note: true,
      createdAt: true,
      shipment: {
        select: {
          id: true,
          shipmentNumber: true,
          order: { select: { orderNumber: true } },
        },
      },
    },
  });
}

export async function listVendorAssignments(vendorId: string, take = 8) {
  return getDatabase().shipmentAssignment.findMany({
    where: { shipment: { vendorId } },
    orderBy: { createdAt: "desc" },
    take,
    select: {
      id: true,
      status: true,
      isActive: true,
      createdAt: true,
      acceptedAt: true,
      declinedAt: true,
      expiresAt: true,
      declineReason: true,
      courier: { select: { id: true, legalName: true, vendorId: true } },
      company: { select: { id: true, name: true } },
      shipment: {
        select: { id: true, shipmentNumber: true, status: true },
      },
    },
  });
}

export async function listVendorCourierAssignments(vendorId: string, take = 12) {
  return getDatabase().shipmentAssignment.findMany({
    where: { courier: { vendorId } },
    orderBy: { createdAt: "desc" },
    take,
    select: {
      id: true,
      status: true,
      createdAt: true,
      acceptedAt: true,
      declinedAt: true,
      expiresAt: true,
      declineReason: true,
      courier: { select: { id: true, legalName: true } },
      shipment: {
        select: { id: true, shipmentNumber: true, status: true },
      },
    },
  });
}

export async function getVendorFeeSummary(vendorId: string) {
  const groups = await getDatabase().shipment.groupBy({
    by: ["currency"],
    where: { vendorId },
    _sum: { deliveryFee: true },
    _count: { _all: true },
  });

  return groups
    .map((group) => ({
      currency: group.currency,
      totalFee: group._sum.deliveryFee,
      shipmentCount: group._count._all,
    }))
    .sort((a, b) => a.currency.localeCompare(b.currency));
}

export async function listAssignableCompanies() {
  return getDatabase().deliveryCompany.findMany({
    where: { status: "APPROVED" },
    orderBy: { name: "asc" },
    take: 100,
    select: { id: true, name: true, city: true, region: true },
  });
}

export async function listVendorCouriers(vendorId: string) {
  return getDatabase().courierProfile.findMany({
    where: { vendorId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      legalName: true,
      phone: true,
      region: true,
      district: true,
      status: true,
      availability: true,
      createdAt: true,
      user: { select: { email: true } },
      applications: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { id: true, status: true, reviewNote: true },
      },
    },
  });
}

export async function listAssignableCouriers(vendorId: string) {
  return getDatabase().courierProfile.findMany({
    where: {
      status: "APPROVED",
      user: { status: "ACTIVE" },
      OR: [{ vendorId }, { vendorId: null }],
    },
    orderBy: { legalName: "asc" },
    select: {
      id: true,
      legalName: true,
      region: true,
      district: true,
      availability: true,
      vendorId: true,
      user: { select: { status: true } },
    },
  });
}

// ---------------------------------------------------------------- courier

export async function getCourierProfileByUser(userId: string) {
  return getDatabase().courierProfile.findUnique({
    where: { userId },
    select: {
      id: true,
      legalName: true,
      phone: true,
      dateOfBirth: true,
      region: true,
      district: true,
      residentialAddress: true,
      experienceNote: true,
      status: true,
      availability: true,
      vendorId: true,
      approvedAt: true,
      suspendedAt: true,
      suspensionReason: true,
      createdAt: true,
      applications: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: {
          id: true,
          status: true,
          submittedAt: true,
          reviewedAt: true,
          reviewNote: true,
          rejectionReason: true,
          resubmissionCount: true,
          documents: {
            where: { deletedAt: null },
            orderBy: { createdAt: "desc" },
            select: {
              id: true,
              type: true,
              status: true,
              reviewNote: true,
              createdAt: true,
            },
          },
        },
      },
      vehicles: {
        where: { active: true },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          type: true,
          make: true,
          model: true,
          plateNumber: true,
          countryCode: true,
        },
      },
      companyLinks: {
        where: { status: "ACTIVE" },
        select: { company: { select: { id: true, name: true } } },
      },
    },
  });
}

export async function listCourierOffers(courierId: string) {
  return getDatabase().shipmentAssignment.findMany({
    where: {
      status: "PENDING",
      isActive: true,
      OR: [{ courierId }, { company: { drivers: { some: { courierId, status: "ACTIVE" } } } }],
    },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      createdAt: true,
      expiresAt: true,
      note: true,
      shipment: {
        select: {
          id: true,
          shipmentNumber: true,
          pickupCity: true,
          pickupAddressLine1: true,
          dropoffCity: true,
          dropoffRegion: true,
          dropoffAddressLine1: true,
          deliveryFee: true,
          currency: true,
          packageCount: true,
          order: { select: { orderNumber: true } },
          vendor: { select: { name: true } },
        },
      },
    },
  });
}

export async function listCourierShipments(courierId: string) {
  return getDatabase().shipment.findMany({
    where: {
      assignments: {
        some: { courierId, status: { in: ["ACCEPTED", "COMPLETED"] } },
      },
    },
    orderBy: { updatedAt: "desc" },
    take: 100,
    select: {
      ...shipmentSummarySelect,
      assignments: activeAssignmentSelect,
    },
  });
}

export async function getCourierShipment(courierId: string, shipmentId: string) {
  return getDatabase().shipment.findFirst({
    where: {
      id: shipmentId,
      assignments: { some: { courierId, status: { in: ["ACCEPTED", "COMPLETED"] } } },
    },
    select: {
      ...shipmentSummarySelect,
      pickupName: true,
      pickupAddressLine1: true,
      pickupAddressLine2: true,
      pickupRegion: true,
      dropoffAddressLine1: true,
      dropoffAddressLine2: true,
      recipientPhone: true,
      deliveryInstructions: true,
      failureReason: true,
      failureNote: true,
      assignments: activeAssignmentSelect,
      statusHistory: {
        orderBy: { createdAt: "asc" },
        select: { id: true, fromStatus: true, toStatus: true, note: true, createdAt: true },
      },
      proofs: {
        orderBy: { createdAt: "desc" },
        take: 5,
        select: {
          id: true,
          type: true,
          otpVerifiedAt: true,
          otpExpiresAt: true,
          otpAttempts: true,
          capturedAt: true,
        },
      },
    },
  });
}

// ---------------------------------------------------------------- company

export async function getCompanyByUser(userId: string) {
  return getDatabase().deliveryCompany.findUnique({
    where: { userId },
    select: {
      id: true,
      name: true,
      slug: true,
      registrationNumber: true,
      description: true,
      phone: true,
      email: true,
      addressLine1: true,
      addressLine2: true,
      city: true,
      region: true,
      district: true,
      countryCode: true,
      status: true,
      submittedAt: true,
      reviewedAt: true,
      reviewNote: true,
      rejectionReason: true,
      approvedAt: true,
      suspendedAt: true,
      suspensionReason: true,
      createdAt: true,
    },
  });
}

export async function listCompanyDrivers(companyId: string) {
  return getDatabase().deliveryCompanyDriver.findMany({
    where: { companyId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      status: true,
      invitedAt: true,
      acceptedAt: true,
      courier: {
        select: {
          id: true,
          legalName: true,
          phone: true,
          region: true,
          district: true,
          status: true,
          availability: true,
          user: { select: { email: true } },
        },
      },
    },
  });
}

export async function listCompanyVehicles(companyId: string) {
  return getDatabase().deliveryVehicle.findMany({
    where: { companyId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      type: true,
      make: true,
      model: true,
      plateNumber: true,
      countryCode: true,
      active: true,
      courierId: true,
      courier: { select: { id: true, legalName: true } },
    },
  });
}

export async function listCompanyShipments(companyId: string) {
  return getDatabase().shipment.findMany({
    where: { assignments: { some: { companyId } } },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: { ...shipmentSummarySelect, assignments: activeAssignmentSelect },
  });
}

export async function getCompanyShipment(companyId: string, shipmentId: string) {
  return getDatabase().shipment.findFirst({
    where: { id: shipmentId, assignments: { some: { companyId } } },
    select: {
      ...shipmentSummarySelect,
      pickupName: true,
      pickupAddressLine1: true,
      pickupRegion: true,
      dropoffAddressLine1: true,
      dropoffAddressLine2: true,
      recipientPhone: true,
      deliveryInstructions: true,
      failureReason: true,
      failureNote: true,
      assignments: {
        where: { companyId, isActive: true },
        select: {
          id: true,
          status: true,
          courier: { select: { id: true, legalName: true, phone: true } },
          company: { select: { id: true, name: true } },
        },
      },
      statusHistory: {
        orderBy: { createdAt: "asc" },
        select: { id: true, fromStatus: true, toStatus: true, note: true, createdAt: true },
      },
    },
  });
}

export async function listCompanyOffers(companyId: string) {
  return getDatabase().shipmentAssignment.findMany({
    where: { companyId, status: "PENDING", isActive: true },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      createdAt: true,
      expiresAt: true,
      note: true,
      shipment: {
        select: {
          id: true,
          shipmentNumber: true,
          pickupCity: true,
          pickupAddressLine1: true,
          dropoffCity: true,
          dropoffRegion: true,
          dropoffAddressLine1: true,
          deliveryFee: true,
          currency: true,
          packageCount: true,
          order: { select: { orderNumber: true } },
          vendor: { select: { name: true } },
        },
      },
    },
  });
}

export async function listAvailableDriversForCompany(companyId: string) {
  return getDatabase().courierProfile.findMany({
    where: {
      status: "APPROVED",
      vendorId: null,
      user: { status: "ACTIVE" },
      companyLinks: { none: { companyId } },
    },
    orderBy: { legalName: "asc" },
    take: 100,
    select: {
      id: true,
      legalName: true,
      region: true,
      district: true,
      availability: true,
      companyLinks: {
        where: { status: { in: ["ACTIVE", "INVITED", "SUSPENDED"] } },
        select: { companyId: true, status: true },
      },
    },
  });
}

export async function getCompanyStats(companyId: string) {
  const [drivers, vehicles, shipments] = await Promise.all([
    getDatabase().deliveryCompanyDriver.count({ where: { companyId, status: "ACTIVE" } }),
    getDatabase().deliveryVehicle.count({ where: { companyId, active: true } }),
    getDatabase().shipmentAssignment.groupBy({
      by: ["status"],
      where: { companyId },
      _count: { _all: true },
    }),
  ]);

  const counts = Object.fromEntries(shipments.map((g) => [g.status, g._count._all])) as Record<
    string,
    number
  >;

  return {
    activeDrivers: drivers,
    activeVehicles: vehicles,
    offers: counts.PENDING ?? 0,
    active: counts.ACCEPTED ?? 0,
    completed: counts.COMPLETED ?? 0,
  };
}

// ---------------------------------------------------------------- admin

export async function getDeliveryOverview() {
  const db = getDatabase();
  const [shipments, pendingCouriers, pendingCompanies, pendingDocuments] = await Promise.all([
    db.shipment.groupBy({ by: ["status"], _count: { _all: true } }),
    db.courierApplication.count({ where: { status: { in: ["PENDING_REVIEW", "UNDER_REVIEW"] } } }),
    db.deliveryCompany.count({ where: { status: "PENDING" } }),
    db.courierDocument.count({ where: { status: "PENDING" } }),
  ]);

  const counts = Object.fromEntries(shipments.map((g) => [g.status, g._count._all])) as Record<
    string,
    number
  >;

  return {
    totalShipments: shipments.reduce((acc, g) => acc + g._count._all, 0),
    activeShipments:
      (counts.ASSIGNED ?? 0) +
      (counts.ACCEPTED ?? 0) +
      (counts.ARRIVED_AT_PICKUP ?? 0) +
      (counts.PICKED_UP ?? 0) +
      (counts.IN_TRANSIT ?? 0) +
      (counts.OUT_FOR_DELIVERY ?? 0),
    delivered: counts.DELIVERED ?? 0,
    failed: (counts.FAILED ?? 0) + (counts.CANCELLED ?? 0) + (counts.RETURNED ?? 0),
    pendingCouriers,
    pendingCompanies,
    pendingDocuments,
  };
}

export async function listPendingCourierApplications() {
  return getDatabase().courierApplication.findMany({
    where: { status: { in: ["PENDING_REVIEW", "UNDER_REVIEW"] } },
    orderBy: { submittedAt: "asc" },
    select: {
      id: true,
      status: true,
      submittedAt: true,
      resubmissionCount: true,
      documents: {
        where: { deletedAt: null },
        orderBy: { createdAt: "asc" },
        select: { id: true, type: true, status: true, createdAt: true },
      },
      courier: {
        select: {
          id: true,
          legalName: true,
          phone: true,
          region: true,
          district: true,
          vendorId: true,
          licenceNumber: true,
          licenceClass: true,
          vehicles: {
            where: { active: true },
            orderBy: { createdAt: "desc" },
            select: { type: true, ownerType: true, ownerName: true },
          },
          user: { select: { email: true, name: true } },
        },
      },
    },
  });
}

export async function listPendingCompanyApplications() {
  return getDatabase().deliveryCompany.findMany({
    where: { status: "PENDING" },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      name: true,
      status: true,
      registrationNumber: true,
      phone: true,
      email: true,
      city: true,
      region: true,
      submittedAt: true,
      createdAt: true,
      user: { select: { id: true, name: true, email: true } },
    },
  });
}

export async function listDocumentQueue() {
  return getDatabase().courierDocument.findMany({
    // Identity slots are reviewed in their own side-by-side queue below, so they must
    // not appear here as well with a second set of decision controls.
    where: { status: "PENDING", deletedAt: null, type: { notIn: identityReviewTypes } },
    orderBy: { createdAt: "asc" },
    take: 100,
    select: {
      id: true,
      type: true,
      status: true,
      contentType: true,
      byteSize: true,
      createdAt: true,
      captureMethod: true,
      captureSurface: true,
      courierApplication: {
        select: {
          courier: {
            select: { id: true, legalName: true, user: { select: { email: true } } },
          },
        },
      },
      company: { select: { id: true, name: true, user: { select: { email: true } } } },
    },
  });
}

/**
 * One courier's own decision alerts, newest first. The recipient id comes from
 * the server session, never from the request, so a notification can only be
 * read by the person it was written for.
 */
export async function listCourierNotifications(userId: string, take = 20) {
  return getDatabase().notification.findMany({
    where: { userId, type: { startsWith: "courier_" } },
    orderBy: { createdAt: "desc" },
    take,
    select: {
      id: true,
      type: true,
      titleKey: true,
      bodyKey: true,
      data: true,
      readAt: true,
      createdAt: true,
    },
  });
}

/**
 * Courier applications whose manual identity captures still await a decision.
 * Only the three identity slots appear here so an administrator sees one review
 * per person instead of three unrelated rows.
 */
export async function listIdentityReviews() {
  const applications = await getDatabase().courierApplication.findMany({
    where: {
      documents: {
        some: { deletedAt: null, status: "PENDING", type: { in: identityReviewTypes } },
      },
    },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: {
      id: true,
      status: true,
      submittedAt: true,
      createdAt: true,
      reviewNote: true,
      resubmissionCount: true,
      courier: {
        select: {
          id: true,
          legalName: true,
          phone: true,
          region: true,
          district: true,
          residentialAddress: true,
          licenceNumber: true,
          licenceClass: true,
          vehicles: {
            where: { active: true },
            orderBy: { createdAt: "desc" },
            select: { type: true, ownerType: true, ownerName: true },
          },
          user: { select: { email: true } },
        },
      },
      documents: {
        where: { deletedAt: null, type: { in: identityReviewTypes } },
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          type: true,
          status: true,
          contentType: true,
          byteSize: true,
          reviewNote: true,
          reviewedAt: true,
          createdAt: true,
          captureMethod: true,
          captureSurface: true,
        },
      },
    },
  });

  // A pending copy that a newer submission replaced is history, not outstanding work.
  return applications.filter((application) => hasPendingIdentityCapture(application.documents));
}

export async function listCourierDirectory() {
  return getDatabase().courierProfile.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
    select: {
      id: true,
      legalName: true,
      phone: true,
      region: true,
      district: true,
      status: true,
      availability: true,
      vendorId: true,
      createdAt: true,
      user: { select: { email: true, status: true } },
      _count: { select: { assignments: true, companyLinks: true } },
    },
  });
}

export async function listCompanyDirectory() {
  return getDatabase().deliveryCompany.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
    select: {
      id: true,
      name: true,
      registrationNumber: true,
      region: true,
      city: true,
      status: true,
      createdAt: true,
      user: { select: { email: true, status: true } },
      _count: { select: { drivers: true, vehicles: true, assignments: true } },
    },
  });
}

export async function listShipmentMonitor() {
  return getDatabase().shipment.findMany({
    orderBy: { createdAt: "desc" },
    take: 100,
    select: {
      ...shipmentSummarySelect,
      assignments: activeAssignmentSelect,
    },
  });
}

export async function listAssignmentMonitor() {
  return getDatabase().shipmentAssignment.findMany({
    orderBy: { createdAt: "desc" },
    take: 100,
    select: {
      id: true,
      status: true,
      isActive: true,
      createdAt: true,
      expiresAt: true,
      acceptedAt: true,
      shipment: { select: { id: true, shipmentNumber: true, status: true } },
      courier: { select: { id: true, legalName: true } },
      company: { select: { id: true, name: true } },
    },
  });
}

export async function listFailedShipments() {
  return getDatabase().shipment.findMany({
    where: { status: "FAILED" },
    orderBy: { failedAt: "desc" },
    take: 100,
    select: {
      ...shipmentSummarySelect,
      failureReason: true,
      failureNote: true,
      failureCount: true,
    },
  });
}

export async function listDeliveryAudit(limit = 50) {
  return getDatabase().auditLog.findMany({
    where: {
      action: {
        in: [
          "SHIPMENT_CREATED",
          "SHIPMENT_READY_FOR_PICKUP",
          "SHIPMENT_ASSIGNED",
          "SHIPMENT_REASSIGNED",
          "SHIPMENT_ASSIGNMENT_ACCEPTED",
          "SHIPMENT_ASSIGNMENT_DECLINED",
          "SHIPMENT_STATUS_UPDATED",
          "SHIPMENT_DELIVERED",
          "SHIPMENT_FAILED",
          "SHIPMENT_RETURNED",
          "SHIPMENT_CANCELLED",
          "COURIER_APPROVED",
          "COURIER_REJECTED",
          "COURIER_SUSPENDED",
          "COURIER_DOCUMENT_REVIEWED",
          "DELIVERY_COMPANY_APPROVED",
          "DELIVERY_COMPANY_REJECTED",
          "DELIVERY_COMPANY_DRIVER_LINKED",
          "DELIVERY_COMPANY_DRIVER_REMOVED",
        ],
      },
    },
    orderBy: { createdAt: "desc" },
    take: limit,
    select: {
      id: true,
      action: true,
      targetType: true,
      targetId: true,
      metadata: true,
      createdAt: true,
      actor: { select: { name: true, email: true } },
    },
  });
}

// ---------------------------------------------------------------- documents

export async function listCourierDocuments(courierId: string) {
  return getDatabase().courierDocument.findMany({
    where: {
      deletedAt: null,
      courierApplication: { courierId },
    },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      type: true,
      status: true,
      contentType: true,
      byteSize: true,
      reviewNote: true,
      reviewedAt: true,
      createdAt: true,
    },
  });
}

export async function listCompanyDocuments(companyId: string) {
  return getDatabase().courierDocument.findMany({
    where: { companyId, deletedAt: null },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      type: true,
      status: true,
      contentType: true,
      byteSize: true,
      reviewNote: true,
      reviewedAt: true,
      createdAt: true,
    },
  });
}

export async function getDocumentAccess(documentId: string) {
  return getDatabase().courierDocument.findUnique({
    where: { id: documentId },
    select: {
      id: true,
      storageKey: true,
      contentType: true,
      status: true,
      deletedAt: true,
      courierApplication: {
        select: { courier: { select: { id: true, userId: true } } },
      },
      company: { select: { id: true, userId: true } },
    },
  });
}
