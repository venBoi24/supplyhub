// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  profile: null as { status: string; applications: Array<{ status: string }> } | null,
}));

const findUnique = vi.hoisted(() => vi.fn(async () => state.profile));

vi.mock("server-only", () => ({}));

vi.mock("@/server/db/client", () => ({
  getDatabase: () => ({
    courierProfile: { findUnique },
  }),
}));

import { loadCourierSignInFacts } from "@/server/delivery/courier-sign-in";

beforeEach(() => {
  state.profile = null;
  findUnique.mockClear();
});

describe("loadCourierSignInFacts", () => {
  it("reads the profile and its latest application from the database", async () => {
    state.profile = { status: "APPROVED", applications: [{ status: "APPROVED" }] };

    await expect(loadCourierSignInFacts("user-1")).resolves.toEqual({
      hasProfile: true,
      lifecycle: "approved",
    });

    expect(findUnique).toHaveBeenCalledWith({
      where: { userId: "user-1" },
      select: {
        status: true,
        applications: {
          take: 1,
          orderBy: { createdAt: "desc" },
          select: { status: true },
        },
      },
    });
  });

  it("reports a missing courier profile as a buyer with no courier lifecycle", async () => {
    await expect(loadCourierSignInFacts("user-1")).resolves.toEqual({
      hasProfile: false,
      lifecycle: null,
    });
  });

  it.each([
    ["PENDING", "DRAFT", "not_submitted"],
    ["PENDING", "PENDING_REVIEW", "submitted"],
    ["PENDING", "UNDER_REVIEW", "submitted"],
    ["APPROVED", "APPROVED", "approved"],
    ["PENDING", "APPROVED", "approved"],
    ["REJECTED", "REJECTED", "rejected"],
    ["PENDING", "RESUBMISSION_REQUIRED", "resubmission"],
    ["SUSPENDED", "APPROVED", "suspended"],
    ["DEACTIVATED", "APPROVED", "deactivated"],
  ] as const)(
    "maps profile %s with application %s to lifecycle %s",
    async (profileStatus, applicationStatus, expected) => {
      state.profile = { status: profileStatus, applications: [{ status: applicationStatus }] };

      await expect(loadCourierSignInFacts("user-1")).resolves.toEqual({
        hasProfile: true,
        lifecycle: expected,
      });
    },
  );
});
