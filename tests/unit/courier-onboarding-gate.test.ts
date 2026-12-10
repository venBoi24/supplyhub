// @vitest-environment node

import { describe, expect, it, vi } from "vitest";

import {
  courierResumeStep,
  courierStateOf,
  courierStepGateFailure,
  isCourierUniqueError,
  type CourierOnboardingRow,
} from "@/server/delivery/courier-onboarding-row";

/**
 * The gate that every courier step action re-checks before it writes.
 *
 * Page guards stop someone typing a URL; these functions stop a crafted form post. A row is faked
 * here instead of read from a database because the rule is about the shape of the row, and the
 * database cannot be part of a unit test.
 */

vi.mock("@/server/db/client", () => ({ getDatabase: () => ({}) }));

const base: CourierOnboardingRow = {
  courierId: "courier-1",
  applicationId: "application-1",
  userId: "user-1",
  email: "delivery.test@supplyhub.local",
  legalName: "Synthetic Test Courier",
  phone: "+255714000123",
  region: "Dar es Salaam",
  district: "Ilala",
  dateOfBirth: null,
  residentialAddress: null,
  experienceNote: null,
  emergencyContactName: null,
  emergencyContactPhone: null,
  nationalIdNumber: null,
  licenceNumber: null,
  licenceClass: null,
  availabilityPreference: null,
  profileStatus: "PENDING",
  applicationStatus: "DRAFT",
  vehicleCount: 0,
  vehicle: null,
  serviceAreaCount: 0,
  serviceAreas: [],
  documentTypes: [],
};

const completed: CourierOnboardingRow = {
  ...base,
  residentialAddress: "1422 Morogoro Road, Ilala",
  documentTypes: ["NATIONAL_ID"],
  vehicleCount: 1,
  serviceAreaCount: 2,
  serviceAreas: [
    { region: "Dar es Salaam", district: "Ilala" },
    { region: "Arusha", district: null },
  ],
};

describe("courierStateOf", () => {
  it("reports an empty state for somebody with no profile row", () => {
    expect(courierStateOf(null)).toEqual({
      profile: null,
      documentTypes: [],
      vehicleCount: 0,
      serviceAreaCount: 0,
      submitted: false,
    });
  });

  it("treats any status other than DRAFT as submitted", () => {
    expect(courierStateOf({ ...completed, applicationStatus: "PENDING_REVIEW" }).submitted).toBe(
      true,
    );
    expect(courierStateOf({ ...completed, applicationStatus: "APPROVED" }).submitted).toBe(true);
    expect(courierStateOf(completed).submitted).toBe(false);
  });
});

describe("courierResumeStep", () => {
  it("points a brand-new applicant at the account page", () => {
    expect(courierResumeStep(null)).toBe("account");
  });

  it("points at the first unfinished page, not the last one saved", () => {
    expect(courierResumeStep(base)).toBe("personal");
    expect(courierResumeStep({ ...base, residentialAddress: "1422 Morogoro Road, Ilala" })).toBe(
      "identity",
    );
    expect(courierResumeStep(completed)).toBe("review");
  });
});

describe("courierStepGateFailure", () => {
  it("lets a draft applicant open the account page with no rows at all", () => {
    expect(courierStepGateFailure("account", null)).toBe(false);
    expect(courierStepGateFailure("personal", null)).toBe(true);
    expect(courierStepGateFailure("service", null)).toBe(true);
  });

  it("refuses a skipped step even though the applicant is signed in", () => {
    expect(courierStepGateFailure("personal", base)).toBe(false);
    expect(courierStepGateFailure("vehicle", base)).toBe(true);
    expect(courierStepGateFailure("identity", base)).toBe(true);
  });

  it("allows a step whose own row is missing but whose earlier steps are saved", () => {
    expect(
      courierStepGateFailure("vehicle", {
        ...base,
        residentialAddress: "x",
        documentTypes: ["NATIONAL_ID"],
      }),
    ).toBe(false);
  });

  it("closes every step once an administrator has moved the application out of DRAFT", () => {
    for (const step of ["account", "personal", "identity", "vehicle", "service"] as const) {
      expect(courierStepGateFailure(step, { ...completed, applicationStatus: "APPROVED" })).toBe(
        true,
      );
    }
  });
});

describe("isCourierUniqueError", () => {
  it("ignores errors that are not a unique-constraint violation", () => {
    expect(isCourierUniqueError(new Error("boom"))).toBe(false);
    expect(isCourierUniqueError(undefined)).toBe(false);
  });
});
