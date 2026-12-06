import { describe, expect, it } from "vitest";

import {
  getPostSignInDestination,
  getSocialSignInDestination,
} from "@/features/identity/sign-in-destination";

describe("getPostSignInDestination", () => {
  it("takes rejected applicants to the appeal form after ordinary sign-in", () => {
    expect(getPostSignInDestination(undefined, "VENDOR", "REJECTED")).toBe(
      "/vendor?appeal=1#appeal",
    );
  });

  it("preserves an intentional destination", () => {
    expect(getPostSignInDestination("/cart", "VENDOR", "REJECTED")).toBe("/cart");
  });

  it("sends approved and pending studios straight to their workspace", () => {
    expect(getPostSignInDestination(undefined, "VENDOR", "PENDING")).toBe("/vendor");
    expect(getPostSignInDestination(undefined, "VENDOR", "APPROVED")).toBe("/vendor");
  });

  it("sends couriers to the courier dashboard instead of a missing route", () => {
    expect(getPostSignInDestination(undefined, "COURIER", null)).toBe("/courier");
    expect(getPostSignInDestination("/courier/documents", "COURIER", null)).toBe(
      "/courier/documents",
    );
  });

  it("sends administrators to the admin dashboard", () => {
    expect(getPostSignInDestination(undefined, "ADMIN", null)).toBe("/admin");
  });

  it("sends buyers to their account page", () => {
    expect(getPostSignInDestination(undefined, "CUSTOMER", null)).toBe("/account");
  });
});

describe("getSocialSignInDestination", () => {
  it("hands a courier hint to the courier application", () => {
    expect(
      getSocialSignInDestination({ intentRole: "COURIER", role: "CUSTOMER" }),
    ).toBe("/courier/register");
  });

  it("hands a seller hint to the studio application", () => {
    expect(getSocialSignInDestination({ intentRole: "SELLER", role: "CUSTOMER" })).toBe(
      "/vendor/apply",
    );
  });

  it("stops hinting once the application exists", () => {
    expect(
      getSocialSignInDestination({
        intentRole: "SELLER",
        role: "CUSTOMER",
        hasVendor: true,
        vendorStatus: "PENDING",
      }),
    ).toBe("/vendor");
    expect(
      getSocialSignInDestination({
        intentRole: "COURIER",
        role: "CUSTOMER",
        hasCourierProfile: true,
      }),
    ).toBe("/account");
  });

  it("prefers an explicit return path over the hint", () => {
    expect(
      getSocialSignInDestination({ intentRole: "COURIER", role: "CUSTOMER", nextPath: "/orders" }),
    ).toBe("/orders");
  });

  it("ignores a hint that contradicts an approved role", () => {
    expect(getSocialSignInDestination({ intentRole: "SELLER", role: "COURIER" })).toBe("/courier");
    expect(getSocialSignInDestination({ intentRole: "COURIER", role: "ADMIN" })).toBe("/admin");
  });

  it("routes a rejected studio to the appeal form like password sign-in does", () => {
    expect(
      getSocialSignInDestination({
        intentRole: "SELLER",
        role: "VENDOR",
        hasVendor: true,
        vendorStatus: "REJECTED",
      }),
    ).toBe("/vendor?appeal=1#appeal");
  });
});
