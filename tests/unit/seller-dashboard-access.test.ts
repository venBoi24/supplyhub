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

vi.mock("@/server/db/client", () => ({
  getDatabase: vi.fn(() => ({ vendor: { findUnique: vi.fn() } })),
}));

import { getDatabase } from "@/server/db/client";
import { getSessionActor } from "@/server/auth/session";
import type { Actor } from "@/server/auth/actor";
import { requireApprovedVendor, requireOnboardingAccess } from "@/server/auth/guards";
import { isApprovedVendor, isVerifiedSeller } from "@/server/auth/policies";

/**
 * The dashboard gate. A seller who has finished onboarding but not verification is still
 * locked out, so every protected studio page refuses them on the server; the stepper in the
 * UI is a progress indicator, not the rule.
 */

const getSessionActorMock = vi.mocked(getSessionActor);
const findUniqueMock = vi.fn();

vi.mocked(getDatabase).mockImplementation(
  () => ({ vendor: { findUnique: findUniqueMock } }) as unknown as ReturnType<typeof getDatabase>,
);

const customer: Actor = {
  id: "user-1",
  name: "Buyer",
  email: "buyer@example.com",
  role: "CUSTOMER",
  status: "ACTIVE",
  vendor: null,
};

const admin: Actor = { ...customer, id: "user-admin", role: "ADMIN" };

interface VendorRow {
  id: string;
  status: string;
  verificationStatus: string;
  companyName: string | null;
  name: string;
  slug: string;
  companyCompletedAt: Date | null;
  shopCompletedAt: Date | null;
  verificationSubmittedAt: Date | null;
}

/**
 * Builds both shapes a guard reads: the session actor, whose vendor slice is only three
 * fields, and the wider row `requireOnboardingAccess` loads from the database. Statuses are
 * plain strings cast to the Prisma enums — no database is contacted by these tests.
 */
function seller(
  status: string,
  verificationStatus: string,
  timestamps: Partial<VendorRow> = {},
): { actor: Actor; row: VendorRow } {
  const row: VendorRow = {
    id: "vendor-1",
    status,
    verificationStatus,
    companyName: null,
    name: "Mama Ntilie Foods",
    slug: "mama-ntilie-foods",
    companyCompletedAt: null,
    shopCompletedAt: null,
    verificationSubmittedAt: null,
    ...timestamps,
  };

  const actor = {
    ...customer,
    id: "user-seller",
    name: "Seller",
    email: "seller@example.com",
    role: "VENDOR",
    vendor: {
      id: row.id,
      status: row.status as never,
      verificationStatus: row.verificationStatus as never,
    },
  } as unknown as Actor;

  return { actor, row };
}

async function expectRedirect(run: () => Promise<unknown>, url: string) {
  await expect(run()).rejects.toThrow(`redirect:${url}`);
}

beforeEach(() => {
  getSessionActorMock.mockReset();
  findUniqueMock.mockReset();
});

describe("seller verification policy", () => {
  it("treats an approved shop with approved documents as a verified seller", () => {
    const { actor } = seller("APPROVED", "APPROVED");

    expect(isApprovedVendor(actor)).toBe(true);
    expect(isVerifiedSeller(actor)).toBe(true);
  });

  it("keeps the dashboard shut while verification is pending", () => {
    const { actor } = seller("APPROVED", "PENDING");

    expect(isApprovedVendor(actor)).toBe(true);
    expect(isVerifiedSeller(actor)).toBe(false);
  });

  it("refuses a rejected submission, a shop still onboarding, and non-sellers", () => {
    expect(isVerifiedSeller(seller("APPROVED", "REJECTED").actor)).toBe(false);
    expect(isApprovedVendor(seller("ONBOARDING", "PENDING").actor)).toBe(false);
    expect(isVerifiedSeller(customer)).toBe(false);
    expect(isVerifiedSeller(admin)).toBe(false);
  });
});

describe("requireApprovedVendor", () => {
  it("sends a signed-out visitor to sign-in with a return path", async () => {
    getSessionActorMock.mockResolvedValue(null);

    await expectRedirect(
      () => requireApprovedVendor("/vendor/orders"),
      "/sign-in?next=%2Fvendor%2Forders",
    );
  });

  it("does not let an administrator use the seller dashboard", async () => {
    getSessionActorMock.mockResolvedValue(admin);

    await expectRedirect(() => requireApprovedVendor(), "/admin/products");
  });

  it("bounces an onboarding or in-review seller back to /vendor", async () => {
    getSessionActorMock.mockResolvedValue(seller("ONBOARDING", "PENDING").actor);
    await expectRedirect(() => requireApprovedVendor(), "/vendor");

    getSessionActorMock.mockResolvedValue(seller("PENDING", "PENDING").actor);
    await expectRedirect(() => requireApprovedVendor(), "/vendor");
  });

  it("sends an approved-but-unverified seller to the verification step", async () => {
    getSessionActorMock.mockResolvedValue(seller("APPROVED", "SUBMITTED").actor);

    await expectRedirect(() => requireApprovedVendor(), "/vendor/onboarding/verification");
  });

  it("lets a verified seller through with their vendor id", async () => {
    getSessionActorMock.mockResolvedValue(seller("APPROVED", "APPROVED").actor);

    await expect(requireApprovedVendor()).resolves.toEqual({
      actor: expect.objectContaining({ id: "user-seller" }),
      vendorId: "vendor-1",
    });
  });
});

describe("requireOnboardingAccess", () => {
  it("refuses a skipped step and resumes at the real one", async () => {
    const { actor, row } = seller("ONBOARDING", "PENDING", {
      companyCompletedAt: new Date("2026-12-01"),
    });
    getSessionActorMock.mockResolvedValue(actor);
    findUniqueMock.mockResolvedValue(row);

    await expectRedirect(() => requireOnboardingAccess("verification"), "/vendor/onboarding/shop");
  });

  it("opens verification once company and shop are both saved", async () => {
    const { actor, row } = seller("ONBOARDING", "PENDING", {
      companyCompletedAt: new Date("2026-12-01"),
      shopCompletedAt: new Date("2026-12-02"),
    });
    getSessionActorMock.mockResolvedValue(actor);
    findUniqueMock.mockResolvedValue(row);

    await expect(requireOnboardingAccess("verification")).resolves.toMatchObject({
      vendor: { verificationSubmittedAt: null },
    });
  });

  it("sends a submitted application to the in-review page", async () => {
    const { actor, row } = seller("PENDING", "SUBMITTED");
    getSessionActorMock.mockResolvedValue(actor);
    findUniqueMock.mockResolvedValue(row);

    await expectRedirect(() => requireOnboardingAccess("company"), "/vendor/onboarding/review");
  });

  it("keeps company and shop editable for a live shop, but sends finished verification home", async () => {
    const { actor, row } = seller("APPROVED", "APPROVED");
    getSessionActorMock.mockResolvedValue(actor);
    findUniqueMock.mockResolvedValue(row);

    await expect(requireOnboardingAccess("shop")).resolves.toMatchObject({ vendor: row });
    await expectRedirect(() => requireOnboardingAccess("verification"), "/vendor");
  });

  it("sends a rejected seller to the status page", async () => {
    const { actor, row } = seller("REJECTED", "REJECTED");
    getSessionActorMock.mockResolvedValue(actor);
    findUniqueMock.mockResolvedValue(row);

    await expectRedirect(() => requireOnboardingAccess("company"), "/vendor");
  });

  it("will not let a plain customer enter the shop step", async () => {
    getSessionActorMock.mockResolvedValue(customer);
    findUniqueMock.mockResolvedValue(null);

    await expectRedirect(() => requireOnboardingAccess("shop"), "/account?denied=vendor");
  });

  it("allows a customer to start the very first step", async () => {
    getSessionActorMock.mockResolvedValue(customer);
    findUniqueMock.mockResolvedValue(null);

    await expect(requireOnboardingAccess("company")).resolves.toEqual({
      actor: customer,
      vendor: null,
    });
  });

  it("routes an administrator to the review queue without a query", async () => {
    getSessionActorMock.mockResolvedValue(admin);

    await expectRedirect(() => requireOnboardingAccess("company"), "/admin/vendors");
    expect(findUniqueMock).not.toHaveBeenCalled();
  });

  /**
   * A handoff link is opened on a phone that is usually signed out, and its token is single-use
   * with a ten-minute life. Sending that visitor to sign-in with only the step path spent the code
   * on a page it could never reach, so the query has to survive the round trip.
   */
  it("carries a handoff token through the sign-in redirect", async () => {
    getSessionActorMock.mockResolvedValue(null);

    await expectRedirect(
      () =>
        requireOnboardingAccess("verification", "/vendor/onboarding/verification?handoff=t-123"),
      "/sign-in?next=%2Fvendor%2Fonboarding%2Fverification%3Fhandoff%3Dt-123",
    );
  });

  it("falls back to the plain step path when no return address is given", async () => {
    getSessionActorMock.mockResolvedValue(null);

    await expectRedirect(
      () => requireOnboardingAccess("verification"),
      "/sign-in?next=%2Fvendor%2Fonboarding%2Fverification",
    );
  });

  it("refuses an off-site return address", async () => {
    getSessionActorMock.mockResolvedValue(null);

    await expectRedirect(
      () => requireOnboardingAccess("verification", "https://evil.example/steal"),
      "/sign-in?next=%2Faccount",
    );
  });
});
