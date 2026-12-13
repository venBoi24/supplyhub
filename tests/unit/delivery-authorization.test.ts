import { describe, expect, it } from "vitest";

import {
  canAccessCompanyResource,
  canAccessCourierResource,
  canManageShipment,
  canManageVendorCourier,
  canReadPrivateDocument,
  canReviewDeliveryApplications,
  canViewShipment,
  type ShipmentAccessResource,
  type ViewerContext,
} from "@/server/delivery/access";

const resource: ShipmentAccessResource = {
  customerId: "customer-1",
  vendorId: "vendor-1",
  courierIds: ["courier-1"],
  companyIds: ["company-1"],
};

function viewer(overrides: Partial<ViewerContext>): ViewerContext {
  return {
    userId: "user-1",
    role: "CUSTOMER",
    vendorId: null,
    courierId: null,
    companyId: null,
    ...overrides,
  };
}

describe("delivery authorization: shipment visibility", () => {
  it("lets the owning customer read only their own shipment", () => {
    expect(canViewShipment(viewer({ userId: "customer-1" }), resource)).toBe(true);
    expect(canViewShipment(viewer({ userId: "customer-2" }), resource)).toBe(false);
  });

  it("scopes vendors to their own vendor id", () => {
    expect(canViewShipment(viewer({ role: "VENDOR", vendorId: "vendor-1" }), resource)).toBe(true);
    expect(canViewShipment(viewer({ role: "VENDOR", vendorId: "vendor-2" }), resource)).toBe(false);
    expect(canViewShipment(viewer({ role: "VENDOR", vendorId: null }), resource)).toBe(false);
  });

  it("scopes couriers and companies to assigned shipments", () => {
    expect(canViewShipment(viewer({ role: "COURIER", courierId: "courier-1" }), resource)).toBe(
      true,
    );
    expect(canViewShipment(viewer({ role: "COURIER", courierId: "courier-2" }), resource)).toBe(
      false,
    );
    expect(
      canViewShipment(viewer({ role: "DELIVERY_COMPANY", companyId: "company-1" }), resource),
    ).toBe(true);
    expect(
      canViewShipment(viewer({ role: "DELIVERY_COMPANY", companyId: "company-2" }), resource),
    ).toBe(false);
  });

  it("gives administrators full visibility", () => {
    expect(canViewShipment(viewer({ role: "ADMIN" }), resource)).toBe(true);
  });

  it("never lets a customer progress a shipment", () => {
    expect(canManageShipment(viewer({ userId: "customer-1" }), resource)).toBe(false);
  });

  it("lets the owning vendor, assigned courier and assigned company progress", () => {
    expect(canManageShipment(viewer({ role: "VENDOR", vendorId: "vendor-1" }), resource)).toBe(
      true,
    );
    expect(canManageShipment(viewer({ role: "COURIER", courierId: "courier-1" }), resource)).toBe(
      true,
    );
    expect(
      canManageShipment(viewer({ role: "DELIVERY_COMPANY", companyId: "company-1" }), resource),
    ).toBe(true);
  });

  it("rejects a vendor whose id does not match", () => {
    expect(canManageShipment(viewer({ role: "VENDOR", vendorId: "vendor-9" }), resource)).toBe(
      false,
    );
  });
});

describe("delivery authorization: private resources", () => {
  it("limits courier resources to the owning courier or an admin", () => {
    expect(
      canAccessCourierResource(viewer({ role: "COURIER", courierId: "c-1" }), { courierId: "c-1" }),
    ).toBe(true);
    expect(
      canAccessCourierResource(viewer({ role: "COURIER", courierId: "c-2" }), { courierId: "c-1" }),
    ).toBe(false);
    expect(canAccessCourierResource(viewer({ role: "ADMIN" }), { courierId: "c-1" })).toBe(true);
  });

  it("limits company resources to the owning company or an admin", () => {
    expect(
      canAccessCompanyResource(viewer({ role: "DELIVERY_COMPANY", companyId: "co-1" }), {
        companyId: "co-1",
      }),
    ).toBe(true);
    expect(
      canAccessCompanyResource(viewer({ role: "DELIVERY_COMPANY", companyId: "co-2" }), {
        companyId: "co-1",
      }),
    ).toBe(false);
  });

  it("only lets a seller manage couriers that belong to that seller", () => {
    expect(
      canManageVendorCourier(viewer({ role: "VENDOR", vendorId: "vendor-1" }), {
        vendorId: "vendor-1",
      }),
    ).toBe(true);
    expect(
      canManageVendorCourier(viewer({ role: "VENDOR", vendorId: "vendor-1" }), { vendorId: null }),
    ).toBe(false);
    expect(
      canManageVendorCourier(viewer({ role: "VENDOR", vendorId: "vendor-1" }), {
        vendorId: "vendor-2",
      }),
    ).toBe(false);
    expect(canManageVendorCourier(viewer({ role: "ADMIN" }), { vendorId: "vendor-1" })).toBe(false);
  });

  it("reserves delivery application review for administrators", () => {
    expect(canReviewDeliveryApplications(viewer({ role: "ADMIN" }))).toBe(true);
    expect(canReviewDeliveryApplications(viewer({ role: "VENDOR", vendorId: "vendor-1" }))).toBe(
      false,
    );
    expect(canReviewDeliveryApplications(viewer({ role: "COURIER", courierId: "c-1" }))).toBe(
      false,
    );
  });

  it("lets only the document owner or an admin read a private document", () => {
    const doc = { courierUserId: "courier-user", companyUserId: null };
    expect(canReadPrivateDocument(viewer({ userId: "courier-user" }), doc)).toBe(true);
    expect(canReadPrivateDocument(viewer({ userId: "someone-else" }), doc)).toBe(false);
    expect(canReadPrivateDocument(viewer({ role: "ADMIN" }), doc)).toBe(true);
    expect(
      canReadPrivateDocument(viewer({ userId: "company-owner" }), {
        courierUserId: null,
        companyUserId: "company-owner",
      }),
    ).toBe(true);
  });

  it("admits the owning seller for their seller-managed driver's documents only", () => {
    const managed = {
      courierUserId: "courier-user",
      companyUserId: null,
      courierVendorIds: ["vendor-1"],
      courierRegistrationSource: "SELLER_MANAGED",
    };

    // The owning seller is the reviewer of their own driver's NIDA and selfie.
    expect(canReadPrivateDocument(viewer({ role: "VENDOR", vendorId: "vendor-1" }), managed)).toBe(
      true,
    );

    // Before activation the profile owner is still null, so the live pending link is what
    // carries the claim — same answer for the seller who created the account.
    expect(
      canReadPrivateDocument(viewer({ role: "VENDOR", vendorId: "vendor-1" }), {
        ...managed,
        courierVendorIds: ["vendor-1"],
      }),
    ).toBe(true);

    // Seller-to-seller isolation, and no seller reading an independent applicant's identity.
    expect(canReadPrivateDocument(viewer({ role: "VENDOR", vendorId: "vendor-2" }), managed)).toBe(
      false,
    );
    expect(
      canReadPrivateDocument(viewer({ role: "VENDOR", vendorId: "vendor-1" }), {
        ...managed,
        courierVendorIds: [],
        courierRegistrationSource: "INDEPENDENT",
      }),
    ).toBe(false);

    // A cancelled or removed claim leaves no live link, so no seller may read the captures.
    expect(
      canReadPrivateDocument(viewer({ role: "VENDOR", vendorId: "vendor-1" }), {
        ...managed,
        courierVendorIds: [],
      }),
    ).toBe(false);

    // The pre-existing resource shape keeps its exact old behavior.
    expect(
      canReadPrivateDocument(viewer({ role: "VENDOR", vendorId: "vendor-1" }), {
        courierUserId: "courier-user",
        companyUserId: null,
      }),
    ).toBe(false);
    expect(canReadPrivateDocument(viewer({ userId: "courier-user" }), managed)).toBe(true);
    expect(canReadPrivateDocument(viewer({ role: "ADMIN" }), managed)).toBe(true);
  });
});
