// @vitest-environment node

import { describe, expect, it, vi } from "vitest";

import {
  courierResumeStep,
  courierStateOf,
  courierStepGateFailure,
  isCourierUniqueError,
} from "@/server/delivery/courier-onboarding-row";
import type { CourierOnboardingRow } from "@/server/delivery/courier-onboarding-row";

/**
 * The single place that decides where a courier applicant belongs and which steps are open to them.
 * The row loader itself talks to the database; everything pinned here is the pure derivation on top
 * of a row, which is what the dispatcher, the page guards and the write guards all share.
 */

vi.mock("@/server/db/client", () => ({ getDatabase: () => ({}) }));

const base: CourierOnboardingRow = {
  courierId: "courier-1",
  applicationId: "application-1",
  userId: "user-1",
  email: "delivery.test@supplyhub.local",
  registrationSource: "INDEPENDENT",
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
  submittedAt: null,
  reviewedAt: null,
  reviewNote: null,
  rejectionReason: null,
  verificationSkippedAt: null,
  vehicleCount: 0,
  vehicle: null,
  serviceAreaCount: 0,
  serviceAreas: [],
  documentTypes: [],
  documents: [],
};

const VERIFIED_DOCS = [
  "NATIONAL_ID",
  "SELFIE",
  "DRIVING_LICENCE",
  "VEHICLE_PHOTO",
  "VEHICLE_REGISTRATION",
];

const completed: CourierOnboardingRow = {
  ...base,
  residentialAddress: "1422 Morogoro Road, Ilala",
  licenceNumber: "TZ-88991",
  licenceClass: "A",
  documentTypes: VERIFIED_DOCS,
  documents: VERIFIED_DOCS.map((type, index) => ({
    id: `document-${index + 1}`,
    type,
    status: "PENDING",
    contentType: "image/jpeg",
    byteSize: 2048,
    createdAt: new Date(`2026-12-0${index + 1}T09:00:00.000Z`),
  })),
  vehicleCount: 1,
  vehicle: {
    type: "MOTORCYCLE",
    make: "Honda",
    model: "CB500F",
    plateNumber: "TQ123ABC",
    capacityKg: "80",
    countryCode: "TZ",
    ownerType: "SELF",
    ownerName: null,
  },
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
      registrationSource: null,
      documentTypes: [],
      vehicle: null,
      vehicleCount: 0,
      serviceAreaCount: 0,
      verificationSkipped: false,
      submitted: false,
    });
  });

  it("carries the licence answers and the ownership declaration into the state", () => {
    const state = courierStateOf(completed);
    expect(state.profile).toMatchObject({ licenceNumber: "TZ-88991", licenceClass: "A" });
    expect(state.vehicle).toMatchObject({ type: "MOTORCYCLE", ownerType: "SELF" });
  });

  it("treats any status other than DRAFT as submitted", () => {
    expect(courierStateOf({ ...completed, applicationStatus: "PENDING_REVIEW" }).submitted).toBe(
      true,
    );
    expect(courierStateOf({ ...completed, applicationStatus: "APPROVED" }).submitted).toBe(true);
    expect(courierStateOf(completed).submitted).toBe(false);
  });

  it("carries a recorded selfie skip into the state", () => {
    expect(courierStateOf(completed).verificationSkipped).toBe(false);
    expect(
      courierStateOf({ ...completed, verificationSkippedAt: new Date("2026-12-13T09:00:00.000Z") })
        .verificationSkipped,
    ).toBe(true);
  });
});

describe("courierResumeStep", () => {
  it("points a brand-new applicant at the account page", () => {
    expect(courierResumeStep(null)).toBe("account");
  });

  it("points at the first unfinished page, not the last one saved", () => {
    expect(courierResumeStep(base)).toBe("personal");
    expect(courierResumeStep({ ...base, residentialAddress: "1422 Morogoro Road, Ilala" })).toBe(
      "verification",
    );
    expect(courierResumeStep(completed)).toBe("review");
  });

  it("moves a deferred-selfie application on to review without the selfie capture", () => {
    expect(
      courierResumeStep({
        ...completed,
        verificationSkippedAt: new Date("2026-12-13T09:00:00.000Z"),
        documentTypes: VERIFIED_DOCS.filter((type) => type !== "SELFIE"),
      }),
    ).toBe("review");
  });

  it("holds a half-documented vehicle back on the verification page instead of review", () => {
    // Every mandatory verification fact is a persisted fact, so a missing logbook or a blank plate
    // pulls the applicant off the review path even though the vehicle row itself exists.
    expect(
      courierResumeStep({
        ...completed,
        documentTypes: ["NATIONAL_ID", "VEHICLE_PHOTO"],
      }),
    ).toBe("verification");
    expect(
      courierResumeStep({
        ...completed,
        vehicle: { ...completed.vehicle!, plateNumber: "" },
      }),
    ).toBe("verification");
    expect(courierResumeStep({ ...completed, vehicle: null })).toBe("verification");

    // The motorised licence answers are part of the same consolidated step now.
    expect(courierResumeStep({ ...completed, licenceNumber: null, licenceClass: null })).toBe(
      "verification",
    );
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
    expect(courierStepGateFailure("verification", base)).toBe(true);
    expect(courierStepGateFailure("service", base)).toBe(true);
  });

  it("allows a step whose own row is missing but whose earlier steps are saved", () => {
    expect(
      courierStepGateFailure("verification", {
        ...base,
        residentialAddress: "x",
      }),
    ).toBe(false);
  });

  it("closes every step once an administrator has moved the application out of DRAFT", () => {
    for (const step of ["account", "personal", "verification", "service"] as const) {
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
