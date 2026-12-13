// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Actor } from "@/server/auth/actor";

const state = vi.hoisted(() => ({
  actor: null as Actor | null,
  profile: null as { id: string; status: string } | null,
  onboardingRow: null as { applicationStatus: string } | null,
}));

vi.mock("@/server/delivery/courier-onboarding-row", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/delivery/courier-onboarding-row")>();
  return {
    ...actual,
    loadCourierOnboardingRow: vi.fn(async () => state.onboardingRow),
    courierResumeStep: vi.fn(() => "personal"),
  };
});

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
}));

vi.mock("@/server/auth/session", () => ({
  getSessionActor: vi.fn(async () => state.actor),
  getPendingSignIn: vi.fn(async () => null),
}));

vi.mock("@/server/db/client", () => ({
  getDatabase: () => ({
    courierProfile: {
      findUnique: vi.fn(async () => state.profile),
    },
  }),
}));

import { requireAdmin, requireApprovedCourier, requireCourier } from "@/server/auth/guards";
import { courierWorkspaceFor } from "@/server/auth/policies";

const courierActor: Actor = {
  id: "courier-user-1",
  name: "Amina Juma",
  email: "amina@example.com",
  role: "COURIER",
  status: "ACTIVE",
  vendor: null,
};

beforeEach(() => {
  state.actor = courierActor;
  state.profile = null;
  state.onboardingRow = null;
});

describe("courier dashboard access", () => {
  it("sends a courier without a profile to registration", async () => {
    await expect(requireCourier("/courier")).rejects.toThrow("redirect:/courier/register");
  });

  it("lets a pending courier open the dashboard so they can see their status", async () => {
    state.profile = { id: "courier-1", status: "PENDING" };

    await expect(requireCourier("/courier")).resolves.toEqual({
      actor: courierActor,
      courierId: "courier-1",
    });
  });

  it("blocks pending and rejected couriers from the approval-gated action path", async () => {
    state.profile = { id: "courier-1", status: "PENDING" };
    await expect(requireApprovedCourier("/courier")).rejects.toThrow(
      "redirect:/courier?denied=notApproved",
    );

    state.profile = { id: "courier-1", status: "REJECTED" };
    await expect(requireApprovedCourier("/courier")).rejects.toThrow(
      "redirect:/courier?denied=notApproved",
    );
  });

  it("lets an approved courier use the approval-gated action path", async () => {
    state.profile = { id: "courier-1", status: "APPROVED" };

    await expect(requireApprovedCourier("/courier")).resolves.toEqual({
      actor: courierActor,
      courierId: "courier-1",
    });
  });

  it("blocks a suspended user account even when the courier profile is approved", async () => {
    state.actor = { ...courierActor, status: "SUSPENDED" };
    state.profile = { id: "courier-1", status: "APPROVED" };

    await expect(requireApprovedCourier("/courier")).rejects.toThrow(
      "redirect:/courier?denied=suspended",
    );
  });

  it("denies buyers and sellers access to the courier workspace", async () => {
    state.actor = { ...courierActor, role: "CUSTOMER" };
    await expect(requireCourier("/courier")).rejects.toThrow("redirect:/account?denied=courier");

    state.actor = { ...courierActor, role: "VENDOR" };
    await expect(requireCourier("/courier")).rejects.toThrow("redirect:/account?denied=courier");
  });

  it("resumes a buyer who already started courier registration instead of denying them", async () => {
    state.actor = { ...courierActor, role: "CUSTOMER" };
    state.onboardingRow = { applicationStatus: "DRAFT" };

    await expect(requireCourier("/courier")).rejects.toThrow("redirect:/courier/register/personal");
  });

  it("sends guests to sign in with the courier dashboard preserved", async () => {
    state.actor = null;

    await expect(requireCourier("/courier")).rejects.toThrow("redirect:/sign-in?next=%2Fcourier");
  });
});

describe("administrator review access", () => {
  it.each(["COURIER", "CUSTOMER", "VENDOR", "DELIVERY_COMPANY"] as const)(
    "refuses a %s calling the admin review guard",
    async (role) => {
      state.actor = { ...courierActor, role };

      await expect(requireAdmin()).rejects.toThrow("redirect:/account?denied=admin");
    },
  );

  it("refuses an administrator on a suspended account", async () => {
    state.actor = { ...courierActor, role: "ADMIN", status: "SUSPENDED" };

    await expect(requireAdmin()).rejects.toThrow("redirect:/account?denied=admin");
  });

  it("sends a guest to sign in", async () => {
    state.actor = null;

    await expect(requireAdmin()).rejects.toThrow("redirect:/sign-in?next=%2Fadmin%2Fvendors");
  });

  it("admits an active administrator", async () => {
    state.actor = { ...courierActor, role: "ADMIN", status: "ACTIVE" };

    await expect(requireAdmin()).resolves.toMatchObject({ id: "courier-user-1", role: "ADMIN" });
  });
});

describe("buyer surface routing for delivery roles", () => {
  it("sends every courier — approved, pending or draft — to the courier workspace", () => {
    expect(courierWorkspaceFor("COURIER")).toBe("/courier");
  });

  it("leaves every other role on the buyer surface", () => {
    for (const role of ["CUSTOMER", "VENDOR", "ADMIN", "DELIVERY_COMPANY"] as const) {
      expect(courierWorkspaceFor(role)).toBeNull();
    }
    expect(courierWorkspaceFor(null)).toBeNull();
    expect(courierWorkspaceFor(undefined)).toBeNull();
  });
});
