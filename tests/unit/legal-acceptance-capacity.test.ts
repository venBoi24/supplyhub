// @vitest-environment node

import { describe, expect, it } from "vitest";

import { legalDocuments } from "@/content/legal/registry";

import {
  isUnsupportedCapacityError,
  legalCapacityForFlow,
  legalActorRoleFor,
  UnsupportedCapacityError,
} from "@/server/legal/actor-role";
import {
  documentsRequiredFor,
  hasLegalRequirements,
  isPublishedLegalDocument,
} from "@/server/legal/requirements";

/**
 * The capacity question is the one a forged form value answers fastest, so every branch of it is
 * exercised here without a database: which capacity a flow creates, which rows have to back the claim,
 * and which account types are deliberately left with nothing to accept.
 */

describe("capacity from a flow", () => {
  it("names the capacity each journey creates", () => {
    expect(legalActorRoleFor({ flow: "BUYER_SIGN_UP" })).toBe("BUYER");
    expect(legalActorRoleFor({ flow: "SELLER_SIGN_UP", links: { vendorId: "v1" } })).toBe("SELLER");
    expect(legalActorRoleFor({ flow: "SELLER_VERIFICATION", links: { vendorId: "v1" } })).toBe(
      "SELLER",
    );
  });

  it("splits couriers on the profile they actually own, not on what they said", () => {
    expect(
      legalActorRoleFor({ flow: "COURIER_APPLICATION", links: { courierVendorId: "v9" } }),
    ).toBe("SELLER_MANAGED_AGENT");
    expect(
      legalActorRoleFor({ flow: "COURIER_APPLICATION", links: { courierVendorId: null } }),
    ).toBe("INDEPENDENT_AGENT");
  });

  it("refuses a seller capacity whose vendor row was never read or does not exist", () => {
    expect(() => legalActorRoleFor({ flow: "SELLER_SIGN_UP", links: {} })).toThrow(
      UnsupportedCapacityError,
    );
    expect(() => legalActorRoleFor({ flow: "SELLER_SIGN_UP", links: { vendorId: null } })).toThrow(
      /seller-capacity-unverified/,
    );
    expect(() =>
      legalActorRoleFor({ flow: "SELLER_VERIFICATION", links: { vendorId: undefined } }),
    ).toThrow(/seller-capacity-unread/);
  });

  it("keeps the rendering question separate from the writing question", () => {
    // A form has to be drawn before the row it creates exists, so the flow alone answers that one —
    // and the account-settings capacity cannot be invented from a flow at all.
    expect(legalCapacityForFlow("SELLER_SIGN_UP")).toBe("SELLER");
    expect(legalCapacityForFlow("SELLER_VERIFICATION")).toBe("SELLER");
    expect(legalCapacityForFlow("BUYER_SIGN_UP")).toBe("BUYER");
    expect(legalCapacityForFlow("COURIER_APPLICATION", { courierVendorId: null })).toBe(
      "INDEPENDENT_AGENT",
    );
    expect(() => legalCapacityForFlow("ACCOUNT_SETTINGS")).toThrow(
      /account-settings-needs-an-account/,
    );
  });
});

describe("capacity from an existing account", () => {
  it("maps the account role onto the capacity it binds", () => {
    expect(legalActorRoleFor({ userRole: "CUSTOMER", links: {} })).toBe("BUYER");
    expect(legalActorRoleFor({ userRole: "VENDOR", links: { vendorId: "v1" } })).toBe("SELLER");
    expect(legalActorRoleFor({ userRole: "COURIER", links: { courierVendorId: "v2" } })).toBe(
      "SELLER_MANAGED_AGENT",
    );
  });

  it("gives an administrator and a delivery company nothing to accept", () => {
    // A platform acts for itself, and a company's drivers accept individually; nobody may be accepted
    // on behalf of either (§14 R5).
    for (const role of ["ADMIN", "DELIVERY_COMPANY"] as const) {
      const error = (() => {
        try {
          legalActorRoleFor({ userRole: role, links: { vendorId: null, courierVendorId: null } });

          return null;
        } catch (caught) {
          return caught;
        }
      })();

      expect(isUnsupportedCapacityError(error)).toBe(true);
    }
  });

  it("refuses an account whose capacity cannot be confirmed from its own rows", () => {
    expect(() => legalActorRoleFor({ links: {} })).toThrow(/no-account-role/);
    expect(() => legalActorRoleFor({ userRole: "VENDOR", links: {} })).toThrow(
      /seller-capacity-unread/,
    );
    expect(() => legalActorRoleFor({ userRole: "COURIER", links: {} })).toThrow(
      /courier-capacity-unread/,
    );
  });
});

describe("the document set a capacity binds", () => {
  it("comes from the registry's own appliesTo and nothing else", () => {
    const buyer = documentsRequiredFor("BUYER");
    const seller = documentsRequiredFor("SELLER");

    expect(buyer.length).toBeGreaterThan(0);
    expect(seller.length).toBeGreaterThan(0);
    expect(buyer.map((document) => document.code)).toEqual(
      [...buyer.map((document) => document.code)].sort(),
    );

    for (const role of ["BUYER", "SELLER", "SELLER_MANAGED_AGENT", "INDEPENDENT_AGENT"] as const) {
      expect(documentsRequiredFor(role).map((document) => document.code)).toEqual(
        legalDocuments
          .filter((document) => document.appliesTo.includes(role))
          .map((document) => document.code)
          .sort(),
      );
    }
  });

  it("binds each capacity to the documents that actually concern it", () => {
    const codes = (role: Parameters<typeof documentsRequiredFor>[0]) =>
      new Set(documentsRequiredFor(role).map((document) => document.code));

    expect(codes("BUYER").has("BUYER_TERMS")).toBe(true);
    expect(codes("BUYER").has("SELLER_AGREEMENT")).toBe(false);
    expect(codes("SELLER").has("SELLER_AGREEMENT")).toBe(true);
    expect(codes("SELLER").has("BUYER_TERMS")).toBe(false);

    // Both delivery capacities carry the partner agreement; which one a courier accepted is a fact
    // recorded on the row, because the same words bind an employed and an unattached partner.
    expect(codes("INDEPENDENT_AGENT").has("DELIVERY_PARTNER_AGREEMENT")).toBe(true);
    expect(codes("SELLER_MANAGED_AGENT").has("DELIVERY_PARTNER_AGREEMENT")).toBe(true);
    expect(codes("INDEPENDENT_AGENT").has("SELLER_AGREEMENT")).toBe(false);
  });

  it("gives every drafted capacity a set, so no acceptance surface is empty by accident", () => {
    for (const role of ["BUYER", "SELLER", "SELLER_MANAGED_AGENT", "INDEPENDENT_AGENT"] as const) {
      expect(hasLegalRequirements(role)).toBe(true);
    }
  });

  it("is unpublished in its entirety until counsel signs the pack off", () => {
    // The whole feature is inert behind this fact; a document that became acceptable on its own would
    // start writing evidence with no review record behind it.
    for (const role of ["BUYER", "SELLER", "SELLER_MANAGED_AGENT", "INDEPENDENT_AGENT"] as const) {
      for (const document of documentsRequiredFor(role)) {
        expect(document.status).toBe("DRAFT_UNPUBLISHED");
        expect(isPublishedLegalDocument(document.code)).toBe(false);
      }
    }

    expect(isPublishedLegalDocument("NOT_A_DOCUMENT_IN_THE_PACK")).toBe(false);
  });
});
