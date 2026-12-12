// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- narrow fakes for the session and the row loader. */

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  actor: null as any,
  row: null as any,
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

vi.mock("@/server/auth/session", () => ({
  getSessionActor: async () => state.actor,
  getPendingSignIn: async () => null,
}));

vi.mock("@/server/delivery/courier-onboarding-row", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/delivery/courier-onboarding-row")>();
  return { ...actual, loadCourierOnboardingRow: async () => state.row };
});

import { requireCourierOnboardingAccess } from "@/server/auth/guards";

const TOKEN = "x".repeat(43);
const HANDOFF_RETURN = `/courier/register/verification/handoff?handoff=${encodeURIComponent(TOKEN)}`;

/**
 * A scanned courier QR is only an invitation, never a login — but the phone that was sent away to
 * sign in must come back holding the same token. These pins prove the handoff URL survives the
 * sign-in redirect and that a courier mid-registration actually gets through.
 */

beforeEach(() => {
  state.actor = null;
  state.row = null;
});

function redirectUrl(error: unknown): string | null {
  const message = error instanceof Error ? error.message : "";
  return message.startsWith("REDIRECT:") ? message.slice("REDIRECT:".length) : null;
}

describe("requireCourierOnboardingAccess with a handoff returnTo", () => {
  it("carries the handoff token through the sign-in redirect", async () => {
    let location: string | null = null;
    try {
      await requireCourierOnboardingAccess("verification", HANDOFF_RETURN);
    } catch (error) {
      location = redirectUrl(error);
    }

    expect(location).toBe(`/sign-in?next=${encodeURIComponent(HANDOFF_RETURN)}`);
    expect(location).toContain(TOKEN);
  });

  it("admits the courier who minted the code", async () => {
    state.actor = { id: "user-1", role: "COURIER" };
    state.row = {
      courierId: "courier-1",
      applicationId: "application-1",
      userId: "user-1",
      email: "c@x.test",
      legalName: "George",
      phone: "+255700000000",
      region: "Dar es Salaam",
      district: "Kinondoni",
      dateOfBirth: null,
      residentialAddress: "12 Sam Nujoma",
      experienceNote: null,
      emergencyContactName: null,
      emergencyContactPhone: null,
      nationalIdNumber: "NID-1",
      licenceNumber: "L-1",
      licenceClass: "A",
      availabilityPreference: null,
      profileStatus: "PENDING",
      applicationStatus: "DRAFT",
      vehicleCount: 1,
      vehicle: {
        type: "MOTORCYCLE",
        make: "Honda",
        model: "Cub",
        plateNumber: "TQ1",
        capacityKg: "",
        countryCode: "TZ",
        ownerType: "SELF",
        ownerName: null,
      },
      serviceAreaCount: 1,
      serviceAreas: [{ region: "Dar es Salaam", district: null }],
      documentTypes: [
        "NATIONAL_ID",
        "SELFIE",
        "DRIVING_LICENCE",
        "VEHICLE_PHOTO",
        "VEHICLE_REGISTRATION",
      ],
      documents: [],
    };

    const access = await requireCourierOnboardingAccess("verification", HANDOFF_RETURN);
    expect(access.actor.id).toBe("user-1");
    expect(access.row?.applicationId).toBe("application-1");
  });

  it("bounces a submitted application to the review page instead of the handoff", async () => {
    state.actor = { id: "user-1", role: "COURIER" };
    state.row = {
      courierId: "courier-1",
      applicationId: "application-1",
      userId: "user-1",
      email: "c@x.test",
      legalName: "George",
      phone: "+255700000000",
      region: "Dar es Salaam",
      district: "Kinondoni",
      dateOfBirth: null,
      residentialAddress: null,
      experienceNote: null,
      emergencyContactName: null,
      emergencyContactPhone: null,
      nationalIdNumber: null,
      licenceNumber: null,
      licenceClass: null,
      availabilityPreference: null,
      profileStatus: "APPROVED",
      applicationStatus: "PENDING_REVIEW",
      vehicleCount: 0,
      vehicle: null,
      serviceAreaCount: 0,
      serviceAreas: [],
      documentTypes: [],
      documents: [],
    };

    let location: string | null = null;
    try {
      await requireCourierOnboardingAccess("verification", HANDOFF_RETURN);
    } catch (error) {
      location = redirectUrl(error);
    }
    expect(location).toBe("/courier/register/review");
  });
});
