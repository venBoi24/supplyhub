import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
}));

vi.mock("@/server/auth/session", () => ({
  getSessionActor: vi.fn(),
  getPendingSignIn: vi.fn(async () => null),
}));

import { getSessionActor } from "@/server/auth/session";
import type { Actor } from "@/server/auth/actor";
import {
  requireActor,
  requireAdmin,
  requireApprovedVendor,
  requireVendorStudioRead,
} from "@/server/auth/guards";

const getSessionActorMock = vi.mocked(getSessionActor);

const customer: Actor = {
  id: "user-customer",
  name: "Customer",
  email: "customer@example.com",
  role: "CUSTOMER",
  status: "ACTIVE",
  vendor: null,
};

const admin: Actor = {
  ...customer,
  id: "user-admin",
  role: "ADMIN",
};

const suspendedAdmin: Actor = {
  ...admin,
  status: "SUSPENDED",
};

const approvedVendor: Actor = {
  ...customer,
  id: "user-vendor",
  role: "VENDOR",
  vendor: { id: "vendor-1", status: "APPROVED", verificationStatus: "APPROVED" },
};

const pendingVendor: Actor = {
  ...customer,
  id: "user-pending",
  role: "VENDOR",
  vendor: { id: "vendor-pending", status: "PENDING", verificationStatus: "PENDING" },
};

describe("requireActor", () => {
  beforeEach(() => {
    getSessionActorMock.mockReset();
  });

  it("returns the current actor", async () => {
    getSessionActorMock.mockResolvedValue(customer);

    await expect(requireActor()).resolves.toEqual(customer);
  });

  it("sends guests to sign in with a safe next path", async () => {
    getSessionActorMock.mockResolvedValue(null);

    await expect(requireActor("/vendor?submitted=1")).rejects.toThrow(
      "redirect:/sign-in?next=%2Fvendor%3Fsubmitted%3D1",
    );
  });

  it("replaces unsafe next paths with the account fallback", async () => {
    getSessionActorMock.mockResolvedValue(null);

    await expect(requireActor("https://evil.example/steal")).rejects.toThrow(
      "redirect:/sign-in?next=%2Faccount",
    );
  });

  /**
   * A phone that scanned a handoff link mid-Google-sign-in has one shot at spending the code, and
   * the pending session bounces it here rather than to the password form. Losing the destination
   * would leave the seller signed in on the studio overview with a burned code.
   */
  it("carries the destination through a pending social session", async () => {
    getSessionActorMock.mockResolvedValue(null);
    const { getPendingSignIn } = await import("@/server/auth/session");
    vi.mocked(getPendingSignIn).mockResolvedValueOnce({
      userId: "user-1",
      email: "seller@example.com",
      name: "Seller",
      provider: "google",
    });

    await expect(requireActor("/vendor/onboarding/verification?handoff=t-123")).rejects.toThrow(
      "redirect:/verify-sign-in?next=%2Fvendor%2Fonboarding%2Fverification%3Fhandoff%3Dt-123",
    );
  });

  it("keeps an unsafe pending destination on the account fallback", async () => {
    getSessionActorMock.mockResolvedValue(null);
    const { getPendingSignIn } = await import("@/server/auth/session");
    vi.mocked(getPendingSignIn).mockResolvedValueOnce({
      userId: "user-1",
      email: "seller@example.com",
      name: "Seller",
      provider: "google",
    });

    await expect(requireActor("https://evil.example/steal")).rejects.toThrow(
      "redirect:/verify-sign-in?next=%2Faccount",
    );
  });
});

describe("requireAdmin", () => {
  beforeEach(() => {
    getSessionActorMock.mockReset();
  });

  it("returns an active admin", async () => {
    getSessionActorMock.mockResolvedValue(admin);

    await expect(requireAdmin()).resolves.toEqual(admin);
  });

  it("denies customers and sends them to the account page", async () => {
    getSessionActorMock.mockResolvedValue(customer);

    await expect(requireAdmin()).rejects.toThrow("redirect:/account?denied=admin");
  });

  it("denies suspended admins", async () => {
    getSessionActorMock.mockResolvedValue(suspendedAdmin);

    await expect(requireAdmin()).rejects.toThrow("redirect:/account?denied=admin");
  });

  it("sends guests to sign in with the admin path preserved", async () => {
    getSessionActorMock.mockResolvedValue(null);

    await expect(requireAdmin()).rejects.toThrow("redirect:/sign-in?next=%2Fadmin%2Fvendors");
  });
});

describe("requireApprovedVendor", () => {
  beforeEach(() => {
    getSessionActorMock.mockReset();
  });

  it("returns the actor and their own vendor id", async () => {
    getSessionActorMock.mockResolvedValue(approvedVendor);

    await expect(requireApprovedVendor()).resolves.toEqual({
      actor: approvedVendor,
      vendorId: "vendor-1",
    });
  });

  it("redirects pending and unaffiliated vendors to the studio gate", async () => {
    getSessionActorMock.mockResolvedValue(pendingVendor);
    await expect(requireApprovedVendor()).rejects.toThrow("redirect:/vendor");

    getSessionActorMock.mockResolvedValue(customer);
    await expect(requireApprovedVendor()).rejects.toThrow("redirect:/vendor");
  });

  it("sends admins to the admin catalog instead of a studio", async () => {
    getSessionActorMock.mockResolvedValue(admin);

    await expect(requireApprovedVendor()).rejects.toThrow("redirect:/admin/products");
  });

  it("preserves the requested studio path for guests", async () => {
    getSessionActorMock.mockResolvedValue(null);

    await expect(requireApprovedVendor("/vendor/products/new")).rejects.toThrow(
      "redirect:/sign-in?next=%2Fvendor%2Fproducts%2Fnew",
    );
  });
});

/**
 * The read-only half of the studio.
 *
 * A seller whose pack is with the review team, or who has been sent back for a clearer capture, owns
 * the numbers on these pages — `canTrade: false` is what stops the pages offering them anything to
 * change. A suspended shop is the one state that keeps nothing, because /vendor is the only screen
 * that explains a suspension and linking away from it is a dead end.
 */
describe("requireVendorStudioRead", () => {
  const withVendor = (
    id: string,
    vendor: {
      status: NonNullable<Actor["vendor"]>["status"];
      verificationStatus: NonNullable<Actor["vendor"]>["verificationStatus"];
    },
  ): Actor => ({
    ...customer,
    id,
    role: "VENDOR",
    vendor: { id: `shop-${id}`, ...vendor },
  });

  beforeEach(() => {
    getSessionActorMock.mockReset();
  });

  const readOnlySellers: [string, Actor][] = [
    [
      "a pack in review",
      withVendor("user-review", { status: "PENDING", verificationStatus: "PENDING_REVIEW" }),
    ],
    [
      "a capture sent back",
      withVendor("user-resubmit", {
        status: "ONBOARDING",
        verificationStatus: "RESUBMISSION_REQUIRED",
      }),
    ],
    [
      "a refused application still on appeal",
      withVendor("user-refused", { status: "REJECTED", verificationStatus: "REJECTED" }),
    ],
    [
      "approved documents awaiting the shop decision",
      withVendor("user-shop-pending", { status: "PENDING", verificationStatus: "APPROVED" }),
    ],
  ];

  it.each(readOnlySellers)("opens the studio read-only for %s", async (_label, actor) => {
    getSessionActorMock.mockResolvedValue(actor);

    await expect(requireVendorStudioRead("/vendor/orders")).resolves.toEqual({
      actor,
      vendorId: `shop-${actor.id}`,
      canTrade: false,
    });
  });

  it("reports trading rights only once the seller is fully approved", async () => {
    getSessionActorMock.mockResolvedValue(approvedVendor);

    await expect(requireVendorStudioRead()).resolves.toMatchObject({ canTrade: true });
  });

  it("closes even the read view for a suspended shop", async () => {
    getSessionActorMock.mockResolvedValue(
      withVendor("user-suspended", { status: "SUSPENDED", verificationStatus: "APPROVED" }),
    );

    await expect(requireVendorStudioRead()).rejects.toThrow("redirect:/vendor");
  });

  it("sends an account with no application to onboarding, or away", async () => {
    getSessionActorMock.mockResolvedValue(customer);

    await expect(requireVendorStudioRead()).rejects.toThrow("redirect:/vendor/onboarding");
  });

  it("sends an administrator to the admin catalog instead of a seller studio", async () => {
    getSessionActorMock.mockResolvedValue(admin);

    await expect(requireVendorStudioRead()).rejects.toThrow("redirect:/admin/products");
  });
});
