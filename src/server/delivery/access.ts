import "server-only";

import type { UserRole } from "@/generated/prisma/enums";

export interface ViewerContext {
  userId: string;
  role: UserRole;
  vendorId: string | null;
  courierId: string | null;
  companyId: string | null;
}

export interface ShipmentAccessResource {
  customerId: string;
  vendorId: string;
  courierIds: readonly string[];
  companyIds: readonly string[];
}

/** Who may read a shipment and its tracking timeline. */
export function canViewShipment(viewer: ViewerContext, resource: ShipmentAccessResource): boolean {
  switch (viewer.role) {
    case "ADMIN":
      return true;
    case "CUSTOMER":
      return viewer.userId === resource.customerId;
    case "VENDOR":
      return viewer.vendorId !== null && viewer.vendorId === resource.vendorId;
    case "COURIER":
      return viewer.courierId !== null && resource.courierIds.includes(viewer.courierId);
    case "DELIVERY_COMPANY":
      return viewer.companyId !== null && resource.companyIds.includes(viewer.companyId);
    default:
      return false;
  }
}

/** Who may progress a shipment (status transitions, proofs). */
export function canManageShipment(
  viewer: ViewerContext,
  resource: ShipmentAccessResource,
): boolean {
  if (viewer.role === "ADMIN") return true;
  if (viewer.role === "VENDOR") {
    return viewer.vendorId !== null && viewer.vendorId === resource.vendorId;
  }
  if (viewer.role === "COURIER") {
    return viewer.courierId !== null && resource.courierIds.includes(viewer.courierId);
  }
  if (viewer.role === "DELIVERY_COMPANY") {
    return viewer.companyId !== null && resource.companyIds.includes(viewer.companyId);
  }
  return false;
}

export function canAccessCourierResource(
  viewer: ViewerContext,
  resource: { courierId: string },
): boolean {
  return viewer.role === "ADMIN" || viewer.courierId === resource.courierId;
}

export function canAccessCompanyResource(
  viewer: ViewerContext,
  resource: { companyId: string },
): boolean {
  return viewer.role === "ADMIN" || viewer.companyId === resource.companyId;
}

export function canManageVendorCourier(
  viewer: ViewerContext,
  resource: { vendorId: string | null },
): boolean {
  return (
    viewer.role === "VENDOR" && viewer.vendorId !== null && viewer.vendorId === resource.vendorId
  );
}

export function canReviewDeliveryApplications(viewer: ViewerContext): boolean {
  return viewer.role === "ADMIN";
}

export function canReadPrivateDocument(
  viewer: ViewerContext,
  resource: {
    courierUserId: string | null;
    companyUserId: string | null;
    /**
     * Present for courier documents: the sellers holding a live claim on a seller-managed
     * driver (the stamped owner after activation, plus the pending link before it) may read
     * their driver's vetting captures (NIDA and selfie) — that is what reviewing them means.
     * Nothing else opens: an independent courier's documents stay admin-and-self only.
     */
    courierVendorIds?: readonly string[];
    courierRegistrationSource?: string | null;
  },
): boolean {
  if (viewer.role === "ADMIN") return true;
  if (resource.courierUserId && viewer.userId === resource.courierUserId) return true;
  if (resource.companyUserId && viewer.userId === resource.companyUserId) return true;
  if (
    viewer.role === "VENDOR" &&
    viewer.vendorId !== null &&
    resource.courierRegistrationSource === "SELLER_MANAGED" &&
    (resource.courierVendorIds ?? []).includes(viewer.vendorId)
  ) {
    return true;
  }
  return false;
}
