import "server-only";

import { IDENTITY_SLOTS, hasPendingIdentityCapture } from "@/features/delivery/identity-rules";
import type { Prisma } from "@/generated/prisma/client";
import {
  AuditAction,
  type CourierAccountStatus,
  type CourierApplicationStatus,
  type CourierLinkStatus,
  type DeliveryDocumentType,
  type ShipmentStatus,
} from "@/generated/prisma/enums";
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

/**
 * Courier-scoped assignment fields. The courier sees their own carried shipment's map, so this
 * variant carries the position columns that `activeAssignmentSelect` deliberately omits.
 */
const courierAssignmentSelect = {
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
        locationConsentAt: true,
        lastLatitude: true,
        lastLongitude: true,
        lastLocationAt: true,
      },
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
// The latest attempt is what the buyer is shown: failing ones stay out of the UI through
// `isActive`, but a finished delivery keeps the courier who carried it on the tracking page.
const buyerAssignmentSelect = {
  orderBy: { createdAt: "desc" },
  take: 1,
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
      pickupConfirmations: {
        select: { party: true, createdAt: true },
      },
      deliveryFeeRecord: {
        select: {
          expectedFee: true,
          actualFee: true,
          currency: true,
          collectionMethod: true,
          transactionReference: true,
          confirmationStatus: true,
          confirmedAt: true,
        },
      },
      disputes: {
        orderBy: { createdAt: "desc" },
        take: 5,
        select: {
          id: true,
          party: true,
          status: true,
          reason: true,
          detail: true,
          resolution: true,
          createdAt: true,
          resolvedAt: true,
        },
      },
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
        orderBy: { createdAt: "desc" },
        take: 5,
        select: { id: true, type: true, otpVerifiedAt: true, capturedAt: true, createdAt: true },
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
    assignedById: true,
    note: true,
    expiresAt: true,
    acceptedAt: true,
    declinedAt: true,
    declineReason: true,
    createdAt: true,
    courier: {
      select: {
        id: true,
        legalName: true,
        phone: true,
        vendorId: true,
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
        { shipmentNumber: { contains: search, mode: "insensitive" as const } },
        { trackingNumber: { contains: search, mode: "insensitive" as const } },
        { order: { orderNumber: { contains: search, mode: "insensitive" as const } } },
        { recipientName: { contains: search, mode: "insensitive" as const } },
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
      pickupConfirmations: {
        orderBy: { createdAt: "asc" },
        select: {
          party: true,
          createdAt: true,
          latitude: true,
          longitude: true,
          actor: { select: { name: true } },
        },
      },
      deliveryFeeRecord: {
        select: {
          expectedFee: true,
          actualFee: true,
          currency: true,
          collectionMethod: true,
          transactionReference: true,
          confirmationStatus: true,
          confirmedAt: true,
        },
      },
      disputes: {
        orderBy: { createdAt: "desc" },
        take: 5,
        select: {
          id: true,
          party: true,
          status: true,
          reason: true,
          detail: true,
          resolution: true,
          createdAt: true,
          resolvedAt: true,
        },
      },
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
  // A parcel whose courier is named but has not collected it is what a seller calls "awaiting
  // pickup": ready on the shelf, promised to someone, still in the shop. `READY_FOR_PICKUP` is the
  // state matching creates an offer from, so it belongs to the same shelf.
  const awaitingPickup = (counts.READY_FOR_PICKUP ?? 0) + assigned;
  const inTransit =
    (counts.PICKED_UP ?? 0) +
    (counts.IN_TRANSIT ?? 0) +
    (counts.OUT_FOR_DELIVERY ?? 0) +
    (counts.ARRIVED_AT_DESTINATION ?? 0);
  const failed = (counts.FAILED ?? 0) + (counts.CANCELLED ?? 0) + (counts.RETURNED ?? 0);

  return {
    total: groups.reduce((acc, g) => acc + g._count._all, 0),
    byStatus: counts,
    pendingFulfillment: counts.PENDING ?? 0,
    awaitingAssignment,
    assigned,
    awaitingPickup,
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
    // Ownership is the vendor pointer, and the pending claim is the link row: a
    // driver the seller created but who has not activated yet has no pointer to
    // filter on, and a detached driver stays visible as history. An independent
    // courier can never appear here — no link and no pointer ever names them.
    where: {
      registrationSource: "SELLER_MANAGED",
      OR: [{ vendorId }, { vendorLinks: { some: { vendorId } } }],
    },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      legalName: true,
      phone: true,
      region: true,
      district: true,
      status: true,
      availability: true,
      registrationSource: true,
      vendorId: true,
      nationalIdNumber: true,
      identityConfirmedAt: true,
      createdAt: true,
      user: { select: { email: true } },
      applications: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: {
          id: true,
          status: true,
          reviewNote: true,
          rejectionReason: true,
          submittedAt: true,
          documents: {
            where: { deletedAt: null },
            orderBy: { createdAt: "desc" },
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
      // Association history for this seller: created, activated, removed — never another seller's links.
      vendorLinks: {
        where: { vendorId },
        orderBy: { createdAt: "desc" },
        take: 10,
        select: {
          id: true,
          status: true,
          createdAt: true,
          acceptedAt: true,
          removedAt: true,
          revokedAt: true,
          removalReason: true,
          createdBy: { select: { id: true, name: true, email: true } },
        },
      },
      // The last few jobs, so the panel can show delivery history without a second round trip.
      assignments: {
        orderBy: { createdAt: "desc" },
        take: 5,
        select: {
          id: true,
          status: true,
          createdAt: true,
          completedAt: true,
          shipment: { select: { id: true, shipmentNumber: true, status: true } },
        },
      },
      _count: { select: { assignments: true } },
    },
  });
}

export async function listAssignableCouriers(vendorId: string) {
  return getDatabase().courierProfile.findMany({
    where: {
      status: "APPROVED",
      user: { status: "ACTIVE" },
      // The vendor's own couriers plus the open independent pool. A detached seller-managed
      // courier (provenance kept, ownership cleared) is deliberately absent: they never
      // satisfied the independent vehicle-and-licence demands, so nothing may assign them.
      OR: [{ vendorId }, { registrationSource: "INDEPENDENT" }],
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
      emergencyContactName: true,
      emergencyContactPhone: true,
      nationalIdNumber: true,
      identityConfirmedAt: true,
      status: true,
      availability: true,
      vendorId: true,
      registrationSource: true,
      feeCollectionMethods: true,
      vendor: { select: { id: true, name: true, companyName: true } },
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

/**
 * The dashboard's four counters. Each one is a real count against the delivery state model
 * rather than the length of a capped list, so a busy driver never sees a number that quietly
 * stopped at a page size.
 */
export async function getCourierDeliveryStats(courierId: string) {
  const db = getDatabase();
  const held: Prisma.ShipmentWhereInput = {
    assignments: { some: { courierId, status: { in: ["ACCEPTED", "COMPLETED"] } } },
  };

  const [available, assigned, inProgress, completed] = await Promise.all([
    db.shipmentAssignment.count({
      where: {
        status: "PENDING",
        isActive: true,
        OR: [{ courierId }, { company: { drivers: { some: { courierId, status: "ACTIVE" } } } }],
      },
    }),
    db.shipment.count({
      where: { ...held, status: { in: ["ASSIGNED", "ACCEPTED", "ARRIVED_AT_PICKUP"] } },
    }),
    db.shipment.count({
      where: {
        ...held,
        status: { in: ["PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY", "ARRIVED_AT_DESTINATION"] },
      },
    }),
    db.shipment.count({ where: { ...held, status: "DELIVERED" } }),
  ]);

  return { available, assigned, inProgress, completed };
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
      readyForPickupAt: true,
      pickedUpAt: true,
      pickupLatitude: true,
      pickupLongitude: true,
      dropoffLatitude: true,
      dropoffLongitude: true,
      assignments: courierAssignmentSelect,
      pickupConfirmations: {
        orderBy: { createdAt: "asc" },
        select: { party: true, createdAt: true },
      },
      deliveryFeeRecord: {
        select: {
          expectedFee: true,
          actualFee: true,
          currency: true,
          collectionMethod: true,
          transactionReference: true,
          confirmationStatus: true,
          confirmedAt: true,
        },
      },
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
  const [
    shipments,
    pendingCouriers,
    courierApplications,
    pendingCompanies,
    pendingDocuments,
    driverGroups,
    matchingShipments,
  ] = await Promise.all([
    db.shipment.groupBy({ by: ["status"], _count: { _all: true } }),
    db.courierApplication.count({
      where: { status: { in: ["PENDING_REVIEW", "UNDER_REVIEW"] } },
    }),
    // Every application, decided or not: the queue behind the door holds all of them, so the
    // figure on the door has to be the same population.
    db.courierApplication.count(),
    db.deliveryCompany.count({ where: { status: "PENDING" } }),
    db.courierDocument.count({ where: { status: "PENDING" } }),
    db.courierProfile.groupBy({ by: ["registrationSource"], _count: { _all: true } }),
    db.shipment.count({
      where: { status: "READY_FOR_PICKUP", providerType: "SUPPLYHUB_COURIER" },
    }),
  ]);

  const counts = Object.fromEntries(shipments.map((g) => [g.status, g._count._all])) as Record<
    string,
    number
  >;
  const driverCounts = Object.fromEntries(
    driverGroups.map((g) => [g.registrationSource, g._count._all]),
  ) as Record<string, number>;

  return {
    totalShipments: shipments.reduce((acc, g) => acc + g._count._all, 0),
    activeShipments:
      (counts.ASSIGNED ?? 0) +
      (counts.ACCEPTED ?? 0) +
      (counts.ARRIVED_AT_PICKUP ?? 0) +
      (counts.PICKED_UP ?? 0) +
      (counts.IN_TRANSIT ?? 0) +
      (counts.OUT_FOR_DELIVERY ?? 0) +
      (counts.ARRIVED_AT_DESTINATION ?? 0),
    delivered: counts.DELIVERED ?? 0,
    failed: (counts.FAILED ?? 0) + (counts.CANCELLED ?? 0) + (counts.RETURNED ?? 0),
    matchingShipments,
    independentDrivers: driverCounts.INDEPENDENT ?? 0,
    sellerManagedDrivers: driverCounts.SELLER_MANAGED ?? 0,
    pendingCouriers,
    courierApplications,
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

export interface CourierDirectoryFilters {
  registrationSource?: "INDEPENDENT" | "SELLER_MANAGED";
  status?: CourierAccountStatus;
  vendorId?: string;
  /** Free text over name, email, phone and NIDA number. */
  q?: string;
  /** Filter on the state of the seller association (link row). */
  linkStatus?: CourierLinkStatus;
}

export async function listCourierDirectory(filters: CourierDirectoryFilters = {}) {
  const q = filters.q?.trim();
  const where: Prisma.CourierProfileWhereInput = {
    ...(filters.registrationSource ? { registrationSource: filters.registrationSource } : {}),
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.linkStatus ? { vendorLinks: { some: { status: filters.linkStatus } } } : {}),
    // A pending-activation driver has no vendor pointer yet and a detached one has
    // lost theirs, so the seller filter has to see through the link rows. The two
    // optional OR groups live under AND so one can never overwrite the other.
    ...(filters.vendorId || q
      ? {
          AND: [
            ...(filters.vendorId
              ? [
                  {
                    OR: [
                      { vendorId: filters.vendorId },
                      { vendorLinks: { some: { vendorId: filters.vendorId } } },
                    ],
                  },
                ]
              : []),
            ...(q
              ? [
                  {
                    OR: [
                      { legalName: { contains: q, mode: "insensitive" as const } },
                      { phone: { contains: q, mode: "insensitive" as const } },
                      { nationalIdNumber: { contains: q, mode: "insensitive" as const } },
                      { user: { email: { contains: q, mode: "insensitive" as const } } },
                    ],
                  },
                ]
              : []),
          ],
        }
      : {}),
  };
  return getDatabase().courierProfile.findMany({
    where,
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
      registrationSource: true,
      nationalIdNumber: true,
      identityConfirmedAt: true,
      createdAt: true,
      user: { select: { email: true, status: true } },
      vendor: {
        select: {
          id: true,
          name: true,
          companyName: true,
          owner: { select: { email: true } },
        },
      },
      applications: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: {
          id: true,
          status: true,
          reviewNote: true,
          rejectionReason: true,
          submittedAt: true,
          reviewedAt: true,
          reviewedBy: { select: { name: true, email: true } },
          documents: {
            where: { deletedAt: null },
            orderBy: { createdAt: "desc" },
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
      vendorLinks: {
        orderBy: { createdAt: "desc" },
        take: 10,
        select: {
          id: true,
          status: true,
          createdAt: true,
          acceptedAt: true,
          removedAt: true,
          revokedAt: true,
          removalReason: true,
          vendor: { select: { id: true, name: true, companyName: true } },
          createdBy: { select: { id: true, name: true, email: true } },
          acceptedBy: { select: { name: true, email: true } },
          removedBy: { select: { name: true, email: true } },
        },
      },
      _count: { select: { assignments: true, companyLinks: true } },
    },
  });
}

export type CourierDirectoryRow = Awaited<ReturnType<typeof listCourierDirectory>>[number];

/** Sellers that have ever held a delivery person, for the admin directory's seller filter. */
export async function listManagedDriverVendors() {
  return getDatabase().vendor.findMany({
    where: {
      OR: [{ managedCouriers: { some: {} } }, { courierLinks: { some: {} } }],
    },
    orderBy: { name: "asc" },
    select: { id: true, name: true, companyName: true },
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

// ---------------------------------------------------------------- admin listings

export type AdminShipmentScope = "active" | "matching" | "delivered" | "failed" | "all";

/**
 * The same status groups `getDeliveryOverview` counts, so a tile and the list behind it can never
 * disagree about what "active" or "failed or returned" means.
 */
const ADMIN_ACTIVE_SHIPMENT_STATUSES: readonly ShipmentStatus[] = [
  "ASSIGNED",
  "ACCEPTED",
  "ARRIVED_AT_PICKUP",
  "PICKED_UP",
  "IN_TRANSIT",
  "OUT_FOR_DELIVERY",
  "ARRIVED_AT_DESTINATION",
];
const ADMIN_FAILED_SHIPMENT_STATUSES: readonly ShipmentStatus[] = [
  "FAILED",
  "CANCELLED",
  "RETURNED",
];

function adminShipmentWhere(scope: AdminShipmentScope): Prisma.ShipmentWhereInput | undefined {
  if (scope === "matching") {
    return { providerType: "SUPPLYHUB_COURIER", status: "READY_FOR_PICKUP" };
  }
  if (scope === "active") return { status: { in: [...ADMIN_ACTIVE_SHIPMENT_STATUSES] } };
  if (scope === "delivered") return { status: "DELIVERED" };
  if (scope === "failed") return { status: { in: [...ADMIN_FAILED_SHIPMENT_STATUSES] } };
  return undefined;
}

export async function listAdminShipments(scope: AdminShipmentScope) {
  return getDatabase().shipment.findMany({
    where: adminShipmentWhere(scope),
    orderBy: { createdAt: "desc" },
    take: 100,
    select: {
      ...shipmentSummarySelect,
      failureReason: true,
      failureNote: true,
      assignments: activeAssignmentSelect,
    },
  });
}

/**
 * The operator's live board: active SupplyHub shipments whose courier can report a position. The
 * rows carry the last fix the courier published; nothing here computes or extrapolates a location.
 */
export async function listLiveShipments() {
  return getDatabase().shipment.findMany({
    where: {
      providerType: "SUPPLYHUB_COURIER",
      status: { in: [...ADMIN_ACTIVE_SHIPMENT_STATUSES] },
      assignments: { some: { isActive: true, courierId: { not: null } } },
    },
    orderBy: { updatedAt: "desc" },
    take: 8,
    select: {
      ...shipmentSummarySelect,
      assignments: courierAssignmentSelect,
    },
  });
}

export type AdminCourierApplicationFilter =
  "waiting" | "draft" | "approved" | "resubmission" | "closed" | "all";

/**
 * The three queues an operator needs before opening any list: disputes nobody has answered,
 * handovers where one side is still outstanding, and parcels parked at the door waiting for
 * the buyer's code. Shape of the status groups matches the listing queries above.
 */
export async function getDeliveryOpsCounts() {
  const db = getDatabase();
  const [openDisputes, pendingHandovers, awaitingCompletion] = await Promise.all([
    db.deliveryDispute.count({
      where: { status: { in: ["OPEN", "UNDER_REVIEW", "AWAITING_EVIDENCE"] } },
    }),
    db.shipment.count({
      where: {
        providerType: "SUPPLYHUB_COURIER",
        status: "ARRIVED_AT_PICKUP",
        OR: [
          { pickupConfirmations: { none: { party: "SELLER" } } },
          { pickupConfirmations: { none: { party: "COURIER" } } },
        ],
      },
    }),
    db.shipment.count({
      where: { providerType: "SUPPLYHUB_COURIER", status: "ARRIVED_AT_DESTINATION" },
    }),
  ]);
  return { openDisputes, pendingHandovers, awaitingCompletion };
}

/**
 * One shipment as the operator sees it: every handover row, the fee record, the codes (never
 * plaintext — only hashes exist), the disputes and the audited status trail in one page.
 */
export async function loadAdminShipment(shipmentId: string) {
  return getDatabase().shipment.findUnique({
    where: { id: shipmentId },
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
      pickupLatitude: true,
      pickupLongitude: true,
      dropoffLatitude: true,
      dropoffLongitude: true,
      assignments: {
        orderBy: { createdAt: "desc" },
        take: 20,
        select: {
          id: true,
          status: true,
          isActive: true,
          assignedById: true,
          note: true,
          expiresAt: true,
          acceptedAt: true,
          declinedAt: true,
          declineReason: true,
          completedAt: true,
          createdAt: true,
          courier: {
            select: {
              id: true,
              legalName: true,
              phone: true,
              availability: true,
              user: { select: { email: true } },
            },
          },
          company: { select: { id: true, name: true, phone: true } },
        },
      },
      pickupConfirmations: {
        orderBy: { createdAt: "asc" },
        select: {
          party: true,
          createdAt: true,
          latitude: true,
          longitude: true,
          accuracyMeters: true,
          actor: { select: { name: true, email: true } },
        },
      },
      deliveryFeeRecord: {
        select: {
          expectedFee: true,
          actualFee: true,
          currency: true,
          collectionMethod: true,
          transactionReference: true,
          confirmationStatus: true,
          confirmedAt: true,
          createdAt: true,
          courier: { select: { id: true, legalName: true } },
          recordedBy: { select: { name: true, email: true } },
        },
      },
      disputes: {
        orderBy: { createdAt: "desc" },
        take: 20,
        select: {
          id: true,
          party: true,
          status: true,
          reason: true,
          detail: true,
          resolution: true,
          createdAt: true,
          resolvedAt: true,
          openedBy: { select: { name: true, email: true } },
          resolvedBy: { select: { name: true, email: true } },
        },
      },
      statusHistory: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          fromStatus: true,
          toStatus: true,
          failureReason: true,
          note: true,
          latitude: true,
          longitude: true,
          createdAt: true,
          actorRole: true,
          actor: { select: { name: true, email: true } },
        },
      },
      proofs: {
        orderBy: { createdAt: "desc" },
        take: 10,
        select: {
          id: true,
          type: true,
          otpVerifiedAt: true,
          otpExpiresAt: true,
          otpAttempts: true,
          capturedAt: true,
          recipientUserId: true,
        },
      },
    },
  });
}

export type AdminShipmentDetail = NonNullable<Awaited<ReturnType<typeof loadAdminShipment>>>;

function adminCourierApplicationWhere(
  filter: AdminCourierApplicationFilter,
): Prisma.CourierApplicationWhereInput | undefined {
  const status: CourierApplicationStatus | { in: CourierApplicationStatus[] } | undefined =
    filter === "waiting"
      ? { in: ["PENDING_REVIEW", "UNDER_REVIEW"] }
      : filter === "draft"
        ? "DRAFT"
        : filter === "approved"
          ? "APPROVED"
          : filter === "resubmission"
            ? "RESUBMISSION_REQUIRED"
            : filter === "closed"
              ? { in: ["REJECTED", "SUSPENDED", "DEACTIVATED"] }
              : undefined;

  return status ? { status } : undefined;
}

/** Every application, whatever its state — the queue an administrator opens a person from. */
export async function listAdminCourierApplications(filter: AdminCourierApplicationFilter) {
  return getDatabase().courierApplication.findMany({
    where: adminCourierApplicationWhere(filter),
    orderBy: filter === "waiting" ? { submittedAt: "asc" } : { createdAt: "desc" },
    take: 200,
    select: {
      id: true,
      status: true,
      submittedAt: true,
      createdAt: true,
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
          licenceNumber: true,
          licenceClass: true,
          status: true,
          registrationSource: true,
          verificationSkippedAt: true,
          vehicles: {
            where: { active: true },
            orderBy: { createdAt: "desc" },
            take: 1,
            select: { type: true, ownerType: true, ownerName: true },
          },
          user: { select: { email: true, name: true } },
        },
      },
    },
  });
}

export type AdminCourierApplication = Awaited<
  ReturnType<typeof listAdminCourierApplications>
>[number];

/**
 * One delivery person as the reviewer sees them: the answers, the vehicle, the service areas and
 * every live capture, so the whole application is reviewable from a single page.
 */
export async function loadAdminCourierApplication(courierId: string) {
  return getDatabase().courierProfile.findUnique({
    where: { id: courierId },
    select: {
      id: true,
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
      availability: true,
      status: true,
      registrationSource: true,
      verificationSkippedAt: true,
      identityConfirmedAt: true,
      createdAt: true,
      user: { select: { id: true, email: true, name: true, status: true } },
      vendor: { select: { id: true, name: true, companyName: true } },
      vehicles: {
        where: { active: true },
        orderBy: { createdAt: "desc" },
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
      },
      serviceAreas: {
        orderBy: { region: "asc" },
        select: { id: true, region: true, district: true },
      },
      applications: {
        take: 1,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          status: true,
          submittedAt: true,
          createdAt: true,
          resubmissionCount: true,
          reviewNote: true,
          rejectionReason: true,
          reviewedAt: true,
          reviewedBy: { select: { name: true, email: true } },
          documents: {
            where: { deletedAt: null },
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
      },
    },
  });
}

export type AdminCourierApplicant = NonNullable<
  Awaited<ReturnType<typeof loadAdminCourierApplication>>
>;

/** The audited submit and decision events that make up a courier's review history. */
export const COURIER_DECISION_ACTIONS = [
  "COURIER_APPLICATION_SUBMITTED",
  "COURIER_APPROVED",
  "COURIER_REJECTED",
  "COURIER_SUSPENDED",
  "COURIER_RESUBMISSION_REQUESTED",
  "COURIER_APPLICATION_REVIEW_STARTED",
] as const satisfies readonly AuditAction[];

export async function listCourierDecisionHistory(courierId: string) {
  return getDatabase().auditLog.findMany({
    where: {
      targetType: "courier",
      targetId: courierId,
      action: { in: [...COURIER_DECISION_ACTIONS] },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 12,
    select: {
      id: true,
      action: true,
      metadata: true,
      createdAt: true,
      actor: { select: { name: true, email: true } },
    },
  });
}

export type CourierDecisionEntry = Awaited<ReturnType<typeof listCourierDecisionHistory>>[number];

/**
 * Every delivery-domain audit action. Derived from the enum prefixes so a new courier, shipment or
 * delivery action is audited on the page the day it is added — there is no second allowlist to rot.
 */
export const DELIVERY_AUDIT_ACTIONS: AuditAction[] = Object.values(AuditAction).filter(
  (action) =>
    action.startsWith("COURIER_") ||
    action.startsWith("DELIVERY_") ||
    action.startsWith("SHIPMENT_"),
);

export const ADMIN_AUDIT_PAGE_SIZE = 25;

export interface AdminAuditFilters {
  /** Free text over target type, target id and the actor's name or email. */
  q?: string;
  action?: AuditAction;
  actorId?: string;
  /** Calendar day (`YYYY-MM-DD`) bounds, inclusive, in the server's timezone. */
  from?: string;
  to?: string;
  page?: number;
}

/** A date-only input becomes a local-day boundary; anything malformed is ignored, not guessed. */
export function parseAuditDay(value: string | undefined, endOfDay: boolean): Date | undefined {
  if (!value) return undefined;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return undefined;
  const [, year, month, day] = match;
  const date = new Date(
    Number(year),
    Number(month) - 1,
    Number(day),
    endOfDay ? 23 : 0,
    endOfDay ? 59 : 0,
    endOfDay ? 59 : 0,
    endOfDay ? 999 : 0,
  );
  return Number.isNaN(date.getTime()) ? undefined : date;
}

export function deliveryAuditWhere(filters: AdminAuditFilters = {}): Prisma.AuditLogWhereInput {
  const q = filters.q?.trim();
  const from = parseAuditDay(filters.from, false);
  const to = parseAuditDay(filters.to, true);

  return {
    action: { in: filters.action ? [filters.action] : DELIVERY_AUDIT_ACTIONS },
    ...(filters.actorId ? { actorId: filters.actorId } : {}),
    ...(from || to
      ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } }
      : {}),
    ...(q
      ? {
          OR: [
            { targetType: { contains: q, mode: "insensitive" as const } },
            { targetId: { contains: q, mode: "insensitive" as const } },
            { actor: { name: { contains: q, mode: "insensitive" as const } } },
            { actor: { email: { contains: q, mode: "insensitive" as const } } },
          ],
        }
      : {}),
  };
}

export async function listAdminDeliveryAudit(filters: AdminAuditFilters = {}) {
  const db = getDatabase();
  const where = deliveryAuditWhere(filters);
  const total = await db.auditLog.count({ where });
  const pageCount = Math.max(1, Math.ceil(total / ADMIN_AUDIT_PAGE_SIZE));
  const page = Math.min(Math.max(filters.page ?? 1, 1), pageCount);
  const events = await db.auditLog.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * ADMIN_AUDIT_PAGE_SIZE,
    take: ADMIN_AUDIT_PAGE_SIZE,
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

  return { events, total, page, pageCount };
}

/** People who have performed at least one delivery action, for the actor filter. */
export async function listDeliveryAuditActors() {
  return getDatabase().user.findMany({
    where: { auditEvents: { some: { action: { in: DELIVERY_AUDIT_ACTIONS } } } },
    orderBy: [{ name: "asc" }, { email: "asc" }],
    take: 200,
    select: { id: true, name: true, email: true },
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
        select: {
          courier: {
            select: {
              id: true,
              userId: true,
              vendorId: true,
              registrationSource: true,
              vendorLinks: {
                where: { status: { in: ["PENDING_ACTIVATION", "ACTIVE"] } },
                select: { vendorId: true },
              },
            },
          },
        },
      },
      company: { select: { id: true, userId: true } },
    },
  });
}
