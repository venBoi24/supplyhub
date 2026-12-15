import type {
  CompanyDriverStatus,
  CourierAccountStatus,
  CourierApplicationStatus,
  CourierAvailability,
  CourierLinkStatus,
  DeliveryDocumentStatus,
  DeliveryMethod,
  DeliveryProviderType,
  ShipmentAssignmentStatus,
  ShipmentStatus,
  VehicleType,
} from "@/generated/prisma/enums";

type BadgeTone = "neutral" | "accent" | "clay" | "success" | "danger";

export const SHIPMENT_STATUS_LABEL_KEYS: Record<ShipmentStatus, string> = {
  PENDING: "delivery.statuses.shipment.PENDING",
  READY_FOR_PICKUP: "delivery.statuses.shipment.READY_FOR_PICKUP",
  ASSIGNED: "delivery.statuses.shipment.ASSIGNED",
  ACCEPTED: "delivery.statuses.shipment.ACCEPTED",
  ARRIVED_AT_PICKUP: "delivery.statuses.shipment.ARRIVED_AT_PICKUP",
  PICKED_UP: "delivery.statuses.shipment.PICKED_UP",
  IN_TRANSIT: "delivery.statuses.shipment.IN_TRANSIT",
  OUT_FOR_DELIVERY: "delivery.statuses.shipment.OUT_FOR_DELIVERY",
  ARRIVED_AT_DESTINATION: "delivery.statuses.shipment.ARRIVED_AT_DESTINATION",
  DELIVERED: "delivery.statuses.shipment.DELIVERED",
  FAILED: "delivery.statuses.shipment.FAILED",
  RETURNED: "delivery.statuses.shipment.RETURNED",
  CANCELLED: "delivery.statuses.shipment.CANCELLED",
};

export const SHIPMENT_STATUS_TONES: Record<ShipmentStatus, BadgeTone> = {
  PENDING: "neutral",
  READY_FOR_PICKUP: "accent",
  ASSIGNED: "accent",
  ACCEPTED: "accent",
  ARRIVED_AT_PICKUP: "accent",
  PICKED_UP: "accent",
  IN_TRANSIT: "accent",
  OUT_FOR_DELIVERY: "accent",
  ARRIVED_AT_DESTINATION: "accent",
  DELIVERED: "success",
  FAILED: "danger",
  RETURNED: "clay",
  CANCELLED: "danger",
};

export const ASSIGNMENT_STATUS_LABEL_KEYS: Record<ShipmentAssignmentStatus, string> = {
  PENDING: "delivery.statuses.assignment.PENDING",
  ACCEPTED: "delivery.statuses.assignment.ACCEPTED",
  DECLINED: "delivery.statuses.assignment.DECLINED",
  EXPIRED: "delivery.statuses.assignment.EXPIRED",
  CANCELLED: "delivery.statuses.assignment.CANCELLED",
  COMPLETED: "delivery.statuses.assignment.COMPLETED",
};

export const ACCOUNT_STATUS_LABEL_KEYS: Record<CourierAccountStatus, string> = {
  PENDING: "delivery.statuses.account.PENDING",
  APPROVED: "delivery.statuses.account.APPROVED",
  REJECTED: "delivery.statuses.account.REJECTED",
  SUSPENDED: "delivery.statuses.account.SUSPENDED",
  DEACTIVATED: "delivery.statuses.account.DEACTIVATED",
};

export const APPLICATION_STATUS_LABEL_KEYS: Record<CourierApplicationStatus, string> = {
  DRAFT: "delivery.statuses.application.DRAFT",
  PENDING_REVIEW: "delivery.statuses.application.PENDING_REVIEW",
  UNDER_REVIEW: "delivery.statuses.application.UNDER_REVIEW",
  APPROVED: "delivery.statuses.application.APPROVED",
  REJECTED: "delivery.statuses.application.REJECTED",
  RESUBMISSION_REQUIRED: "delivery.statuses.application.RESUBMISSION_REQUIRED",
  SUSPENDED: "delivery.statuses.application.SUSPENDED",
  DEACTIVATED: "delivery.statuses.application.DEACTIVATED",
};

export const DOCUMENT_STATUS_LABEL_KEYS: Record<DeliveryDocumentStatus, string> = {
  PENDING: "delivery.statuses.document.PENDING",
  APPROVED: "delivery.statuses.document.APPROVED",
  REJECTED: "delivery.statuses.document.REJECTED",
  RESUBMISSION_REQUIRED: "delivery.statuses.document.RESUBMISSION_REQUIRED",
  EXPIRED: "delivery.statuses.document.EXPIRED",
};

export const DRIVER_STATUS_LABEL_KEYS: Record<CompanyDriverStatus, string> = {
  INVITED: "delivery.statuses.driver.INVITED",
  ACTIVE: "delivery.statuses.driver.ACTIVE",
  SUSPENDED: "delivery.statuses.driver.SUSPENDED",
  REMOVED: "delivery.statuses.driver.REMOVED",
};

export const AVAILABILITY_LABEL_KEYS: Record<CourierAvailability, string> = {
  OFFLINE: "delivery.statuses.availability.OFFLINE",
  ONLINE: "delivery.statuses.availability.ONLINE",
  ON_DELIVERY: "delivery.statuses.availability.ON_DELIVERY",
};

export const LINK_STATUS_LABEL_KEYS: Record<CourierLinkStatus, string> = {
  PENDING_ACTIVATION: "delivery.statuses.link.PENDING_ACTIVATION",
  ACTIVE: "delivery.statuses.link.ACTIVE",
  CANCELLED: "delivery.statuses.link.CANCELLED",
  REMOVED: "delivery.statuses.link.REMOVED",
  // Dormant labels from the invitation era, kept for the rows that carry them.
  INVITED: "delivery.statuses.link.INVITED",
  REVOKED: "delivery.statuses.link.REVOKED",
};

export function linkStatusTone(status: CourierLinkStatus): BadgeTone {
  if (status === "ACTIVE") return "success";
  if (status === "CANCELLED" || status === "REVOKED") return "danger";
  if (status === "REMOVED") return "clay";
  return "accent";
}

export const VEHICLE_TYPE_LABEL_KEYS: Record<VehicleType, string> = {
  BICYCLE: "delivery.statuses.vehicle.BICYCLE",
  MOTORCYCLE: "delivery.statuses.vehicle.MOTORCYCLE",
  CAR: "delivery.statuses.vehicle.CAR",
  VAN: "delivery.statuses.vehicle.VAN",
  TRUCK: "delivery.statuses.vehicle.TRUCK",
  OTHER: "delivery.statuses.vehicle.OTHER",
};

export const PROVIDER_TYPE_LABEL_KEYS: Record<DeliveryProviderType, string> = {
  SUPPLYHUB_COURIER: "delivery.statuses.provider.SUPPLYHUB_COURIER",
  SELLER: "delivery.statuses.provider.SELLER",
  EXTERNAL_COMPANY: "delivery.statuses.provider.EXTERNAL_COMPANY",
};

export const DELIVERY_METHOD_LABEL_KEYS: Record<DeliveryMethod, string> = {
  PICKUP: "delivery.statuses.method.PICKUP",
  DELIVERY: "delivery.statuses.method.DELIVERY",
  STANDARD: "delivery.statuses.method.STANDARD",
  SELLER_DELIVERY: "delivery.statuses.method.SELLER_DELIVERY",
  STORE_PICKUP: "delivery.statuses.method.STORE_PICKUP",
};

export function assignmentStatusTone(status: ShipmentAssignmentStatus): BadgeTone {
  if (status === "ACCEPTED" || status === "COMPLETED") return "success";
  if (status === "DECLINED" || status === "CANCELLED") return "danger";
  if (status === "EXPIRED") return "clay";
  return "accent";
}

export function accountStatusTone(status: CourierAccountStatus): BadgeTone {
  if (status === "APPROVED") return "success";
  if (status === "REJECTED" || status === "SUSPENDED" || status === "DEACTIVATED") return "danger";
  return "accent";
}

export function documentStatusTone(status: DeliveryDocumentStatus): BadgeTone {
  if (status === "APPROVED") return "success";
  if (status === "REJECTED") return "danger";
  if (status === "RESUBMISSION_REQUIRED" || status === "EXPIRED") return "clay";
  return "accent";
}

export function driverStatusTone(status: CompanyDriverStatus): BadgeTone {
  if (status === "ACTIVE") return "success";
  if (status === "REMOVED" || status === "SUSPENDED") return "danger";
  return "accent";
}

export function availabilityTone(availability: CourierAvailability): BadgeTone {
  if (availability === "ONLINE") return "success";
  if (availability === "ON_DELIVERY") return "accent";
  return "neutral";
}

export const TERMINAL_SHIPMENT_STATUSES: readonly ShipmentStatus[] = [
  "DELIVERED",
  "RETURNED",
  "CANCELLED",
];

/**
 * The seller's delivery desk, as six shelves rather than thirteen statuses.
 *
 * A seller does not think in `ARRIVED_AT_PICKUP`; they think in "who has not come yet" and "what is on
 * the road". Each shelf is a set of real statuses, so a tab and the count on the dashboard tile are the
 * same query — a tile can never promise a list the tab does not show. Every shipment is in exactly one
 * shelf, which is what lets the counts add up to the shop's total.
 */
export const VENDOR_DELIVERY_SHELVES = [
  "awaiting_assignment",
  "awaiting_pickup",
  "in_transit",
  "delivered",
  "issues",
] as const;

export type VendorDeliveryShelf = (typeof VENDOR_DELIVERY_SHELVES)[number];

export const VENDOR_DELIVERY_SHELF_STATUSES: Record<
  VendorDeliveryShelf,
  readonly ShipmentStatus[]
> = {
  awaiting_assignment: ["PENDING"],
  awaiting_pickup: ["READY_FOR_PICKUP", "ASSIGNED", "ACCEPTED", "ARRIVED_AT_PICKUP"],
  in_transit: ["PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY", "ARRIVED_AT_DESTINATION"],
  delivered: ["DELIVERED"],
  issues: ["FAILED", "RETURNED", "CANCELLED"],
};

export const VENDOR_DELIVERY_SHELF_LABEL_KEYS: Record<VendorDeliveryShelf, string> = {
  awaiting_assignment: "delivery.seller.shelves.awaiting_assignment",
  awaiting_pickup: "delivery.seller.shelves.awaiting_pickup",
  in_transit: "delivery.seller.shelves.in_transit",
  delivered: "delivery.seller.shelves.delivered",
  issues: "delivery.seller.shelves.issues",
};

/**
 * A shelf's tone. `issues` is only alarming when there is something in it; an empty shelf stays quiet so
 * the strip does not shout red at a shop with nothing wrong.
 */
export function vendorDeliveryShelfTone(shelf: VendorDeliveryShelf, count: number): BadgeTone {
  if (shelf === "delivered") return count > 0 ? "success" : "neutral";
  if (shelf === "issues") return count > 0 ? "danger" : "neutral";
  if (shelf === "awaiting_assignment") return count > 0 ? "clay" : "neutral";
  return count > 0 ? "accent" : "neutral";
}

/** Shelf → how many of the shop's shipments are on it, from the raw per-status counts. */
export function vendorDeliveryShelfCounts(
  byStatus: Partial<Record<ShipmentStatus, number>>,
): Record<VendorDeliveryShelf, number> {
  const counts = {} as Record<VendorDeliveryShelf, number>;
  for (const shelf of VENDOR_DELIVERY_SHELVES) {
    counts[shelf] = VENDOR_DELIVERY_SHELF_STATUSES[shelf].reduce(
      (total, status) => total + (byStatus[status] ?? 0),
      0,
    );
  }
  return counts;
}
