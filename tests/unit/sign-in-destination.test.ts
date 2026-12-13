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

  it("keeps every other seller state inside the studio instead of the buyer area", () => {
    expect(getPostSignInDestination(undefined, "VENDOR", "ONBOARDING")).toBe("/vendor");
    expect(getPostSignInDestination(undefined, "VENDOR", "SUSPENDED")).toBe("/vendor");
    expect(getPostSignInDestination(undefined, "VENDOR", null)).toBe("/vendor");
    expect(getPostSignInDestination(undefined, "VENDOR", undefined)).toBe("/vendor");
  });

  it("routes an applicant whose role only flips on approval to the studio", () => {
    expect(getPostSignInDestination(undefined, "CUSTOMER", "ONBOARDING")).toBe("/vendor");
    expect(getPostSignInDestination(undefined, "CUSTOMER", "SUSPENDED")).toBe("/vendor");
  });

  it("still honours a requested destination for a seller", () => {
    expect(getPostSignInDestination("/vendor/products", "VENDOR", "SUSPENDED")).toBe(
      "/vendor/products",
    );
    expect(getPostSignInDestination("/checkout", "CUSTOMER", "ONBOARDING")).toBe("/checkout");
  });

  it("sends couriers to the courier dashboard instead of a missing route", () => {
    expect(getPostSignInDestination(undefined, "COURIER", null)).toBe("/courier");
    expect(getPostSignInDestination("/courier/documents", "COURIER", null)).toBe(
      "/courier/documents",
    );
  });

  it("keeps a courier out of the buyer account whatever the next path asked for", () => {
    expect(getPostSignInDestination("/account", "COURIER", null)).toBe("/courier");
    expect(getPostSignInDestination("/account/orders", "COURIER", null)).toBe("/courier");
    expect(getPostSignInDestination("/cart", "COURIER", null)).toBe("/courier");
  });

  it("sends administrators to the admin dashboard", () => {
    expect(getPostSignInDestination(undefined, "ADMIN", null)).toBe("/admin");
  });

  it("sends buyers to their account page", () => {
    expect(getPostSignInDestination(undefined, "CUSTOMER", null)).toBe("/account");
  });

  it("routes a buyer whose courier registration is in flight into the courier flow", () => {
    expect(getPostSignInDestination(undefined, "CUSTOMER", null, true)).toBe("/courier");
    // An explicit destination still wins, exactly like the seller row above.
    expect(getPostSignInDestination("/cart", "CUSTOMER", null, true)).toBe("/cart");
    // A seller application in flight keeps the studio as the landing place.
    expect(getPostSignInDestination(undefined, "CUSTOMER", "ONBOARDING", true)).toBe("/vendor");
  });

  it("carries a scanned QR handoff token through the login redirect", () => {
    const handoff =
      "/courier/register/verification/handoff?handoff=Zm9vYmFyYmF6MTIzNDU2Nzg5MDEyMzQ1Njc4OTAxMjM0NTY3OA";

    expect(getPostSignInDestination(handoff, "COURIER", null)).toBe(handoff);
    expect(getPostSignInDestination(handoff, "CUSTOMER", null)).toBe(handoff);
    // A mid-onboarding seller role flip must not outrank the phone's pending capture either.
    expect(getPostSignInDestination(handoff, "CUSTOMER", "ONBOARDING")).toBe(handoff);
  });
});

describe("getSocialSignInDestination", () => {
  it("hands a courier hint to the courier application", () => {
    expect(getSocialSignInDestination({ intentRole: "COURIER", role: "CUSTOMER" })).toBe(
      "/courier/register",
    );
  });

  it("hands a seller hint to the studio application", () => {
    expect(getSocialSignInDestination({ intentRole: "SELLER", role: "CUSTOMER" })).toBe(
      "/vendor/onboarding",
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
    // The hint is no longer needed: the existing courier profile itself routes the sign-in,
    // and `/courier` forwards the applicant to the step that finishes the application.
    expect(
      getSocialSignInDestination({
        intentRole: "COURIER",
        role: "CUSTOMER",
        hasCourierProfile: true,
      }),
    ).toBe("/courier");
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
