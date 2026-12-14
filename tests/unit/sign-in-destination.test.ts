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

  it("sends an approved delivery person straight to the courier workspace", () => {
    expect(getPostSignInDestination(undefined, "COURIER", null, true, "approved")).toBe("/courier");
    expect(getPostSignInDestination("/courier/offers", "COURIER", null, true, "approved")).toBe(
      "/courier/offers",
    );
    expect(getPostSignInDestination("/account", "COURIER", null, true, "approved")).toBe(
      "/courier",
    );
    expect(getPostSignInDestination("/admin", "COURIER", null, true, "approved")).toBe("/courier");
  });

  it("never sends an approved delivery person into courier onboarding or another role area", () => {
    expect(getPostSignInDestination("/courier/register", "COURIER", null, true, "approved")).toBe(
      "/courier",
    );
    expect(
      getPostSignInDestination(
        "/courier/register/verification/handoff?handoff=abc",
        "COURIER",
        null,
        true,
        "approved",
      ),
    ).toBe("/courier");
    expect(getPostSignInDestination("/courier/company", "COURIER", null, true, "approved")).toBe(
      "/courier",
    );
  });

  it("routes a draft delivery applicant into the application completion flow", () => {
    expect(getPostSignInDestination(undefined, "COURIER", null, true, "not_submitted")).toBe(
      "/courier/register",
    );
    expect(
      getPostSignInDestination(
        "/courier/register/verification/handoff?handoff=abc",
        "COURIER",
        null,
        true,
        "not_submitted",
      ),
    ).toBe("/courier/register/verification/handoff?handoff=abc");
    expect(getPostSignInDestination("/cart", "COURIER", null, true, "not_submitted")).toBe(
      "/courier/register",
    );
    expect(getPostSignInDestination(undefined, "CUSTOMER", null, true, "not_submitted")).toBe(
      "/courier/register",
    );
  });

  it.each(["submitted", "rejected", "resubmission", "suspended", "deactivated"] as const)(
    "keeps a %s delivery person on the courier status screen",
    (lifecycle) => {
      expect(getPostSignInDestination(undefined, "COURIER", null, true, lifecycle)).toBe(
        "/courier",
      );
      expect(getPostSignInDestination("/courier/offers", "COURIER", null, true, lifecycle)).toBe(
        "/courier",
      );
      expect(getPostSignInDestination("/courier/register", "COURIER", null, true, lifecycle)).toBe(
        "/courier",
      );
      expect(getPostSignInDestination("/account", "COURIER", null, true, lifecycle)).toBe(
        "/courier",
      );
    },
  );

  it("keeps an approved profile out of the buyer area even when the role is stale", () => {
    expect(getPostSignInDestination("/cart", "CUSTOMER", null, true, "approved")).toBe("/courier");
    expect(getPostSignInDestination(undefined, "CUSTOMER", null, true, "approved")).toBe(
      "/courier",
    );
  });

  it("leaves other roles on their existing destinations when courier facts are supplied", () => {
    expect(getPostSignInDestination(undefined, "ADMIN", null, false, null)).toBe("/admin");
    expect(getPostSignInDestination("/admin/vendors", "ADMIN", null, false, null)).toBe(
      "/admin/vendors",
    );
    expect(getPostSignInDestination(undefined, "VENDOR", "PENDING", false, null)).toBe("/vendor");
    expect(getPostSignInDestination(undefined, "CUSTOMER", null, false, null)).toBe("/account");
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

  it("uses the stored courier lifecycle for social sign-in too", () => {
    expect(
      getSocialSignInDestination({
        intentRole: "COURIER",
        role: "COURIER",
        hasCourierProfile: true,
        courierLifecycle: "approved",
      }),
    ).toBe("/courier");
    expect(
      getSocialSignInDestination({
        intentRole: "COURIER",
        role: "CUSTOMER",
        hasCourierProfile: true,
        courierLifecycle: "not_submitted",
      }),
    ).toBe("/courier/register");
    expect(
      getSocialSignInDestination({
        intentRole: "COURIER",
        role: "COURIER",
        hasCourierProfile: true,
        courierLifecycle: "submitted",
        nextPath: "/courier/offers",
      }),
    ).toBe("/courier");
  });
});
