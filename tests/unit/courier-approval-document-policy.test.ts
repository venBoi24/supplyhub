// @vitest-environment node

import { describe, expect, it } from "vitest";

import {
  evaluateApprovalForSource,
  evaluateCourierApprovalDocuments,
  evaluateSellerManagedApprovalDocuments,
} from "@/server/delivery/document-policy";
import type {
  DeliveryDocumentStatus,
  DeliveryDocumentType,
  VehicleOwnerType,
  VehicleType,
} from "@/generated/prisma/enums";

function documents(
  ...entries: readonly (readonly [DeliveryDocumentType, DeliveryDocumentStatus])[]
) {
  return entries.map(([type, status]) => ({ type, status }));
}

/** Identity captures, newest last, the way a resubmission leaves them on file. */
function dated(
  ...entries: readonly (readonly [DeliveryDocumentType, DeliveryDocumentStatus, string])[]
) {
  return entries.map(([type, status, at]) => ({ type, status, createdAt: new Date(at) }));
}

/** The three captures an administrator must compare before approving. */
const VERIFIED_IDENTITY = [
  ["NATIONAL_ID_FRONT", "APPROVED"],
  ["NATIONAL_ID_BACK", "APPROVED"],
  ["SELFIE", "APPROVED"],
] as const satisfies readonly (readonly [DeliveryDocumentType, DeliveryDocumentStatus])[];

function outcomeOf(
  type: DeliveryDocumentType,
  result: ReturnType<typeof evaluateCourierApprovalDocuments>,
) {
  return result.checks.find((check) => check.type === type);
}

/** The gate outcome a stored status maps to. */
const outcomeOfStatus = (status: DeliveryDocumentStatus): string =>
  status === "APPROVED" ? "SATISFIED" : status;

describe("evaluateCourierApprovalDocuments", () => {
  it("requires an approved National ID for every courier", () => {
    const empty = evaluateCourierApprovalDocuments({ documents: [], vehicleType: "BICYCLE" });

    expect(empty.ready).toBe(false);
    expect(empty.nationalId).toEqual({
      type: "NATIONAL_ID",
      mandatory: true,
      outcome: "MISSING",
      status: null,
    });
  });

  it("reports the stored status alongside the outcome", () => {
    const result = evaluateCourierApprovalDocuments({
      documents: documents(["NATIONAL_ID", "EXPIRED"], ["SELFIE", "APPROVED"]),
      vehicleType: "BICYCLE",
    });

    expect(outcomeOf("NATIONAL_ID", result)).toMatchObject({
      outcome: "EXPIRED",
      status: "EXPIRED",
    });
  });

  it.each(["MOTORCYCLE", "CAR", "VAN", "TRUCK"] as VehicleType[])(
    "requires licence and registration for a %s",
    (vehicleType) => {
      const result = evaluateCourierApprovalDocuments({
        documents: documents(...VERIFIED_IDENTITY),
        vehicleType,
      });

      expect(result.ready).toBe(false);
      expect(result.blocking.map((check) => check.type)).toEqual([
        "DRIVING_LICENCE",
        "VEHICLE_REGISTRATION",
      ]);
    },
  );

  it.each(["BICYCLE", "OTHER", null] as (VehicleType | null)[])(
    "does not demand motor-vehicle paperwork for %s",
    (vehicleType) => {
      const result = evaluateCourierApprovalDocuments({
        documents: documents(...VERIFIED_IDENTITY),
        vehicleType,
      });

      expect(result.ready).toBe(true);
      expect(outcomeOf("DRIVING_LICENCE", result)).toMatchObject({ mandatory: false });
      expect(outcomeOf("VEHICLE_REGISTRATION", result)).toMatchObject({ mandatory: false });
    },
  );

  it("ignores non-mandatory uploads when deciding readiness", () => {
    const result = evaluateCourierApprovalDocuments({
      documents: documents(
        ...VERIFIED_IDENTITY,
        ["DRIVING_LICENCE", "APPROVED"],
        ["VEHICLE_REGISTRATION", "APPROVED"],
        ["PROFILE_PHOTO", "REJECTED"],
        ["VEHICLE_PHOTO", "PENDING"],
      ),
      vehicleType: "CAR",
    });

    expect(result.ready).toBe(true);
    expect(result.checks.map((check) => check.type)).toEqual([
      "NATIONAL_ID",
      "SELFIE",
      "DRIVING_LICENCE",
      "VEHICLE_REGISTRATION",
      "VEHICLE_AUTHORIZATION",
    ]);
  });

  it("judges the newest copy of a type, not the history behind it", () => {
    const approved = evaluateCourierApprovalDocuments({
      documents: dated(
        ["NATIONAL_ID", "REJECTED", "2026-11-20T09:00:00.000Z"],
        ["NATIONAL_ID", "APPROVED", "2026-12-01T09:00:00.000Z"],
        ["SELFIE", "APPROVED", "2026-12-01T09:00:00.000Z"],
      ),
      vehicleType: "BICYCLE",
    });

    expect(approved.nationalId.outcome).toBe("SATISFIED");
    expect(approved.ready).toBe(true);

    // A newer upload supersedes the approval it replaced, so the reviewer is
    // told a decision is outstanding rather than shown a stale clearance.
    const superseded = evaluateCourierApprovalDocuments({
      documents: dated(
        ["NATIONAL_ID", "APPROVED", "2026-11-20T09:00:00.000Z"],
        ["NATIONAL_ID", "PENDING", "2026-12-01T09:00:00.000Z"],
        ["SELFIE", "APPROVED", "2026-12-01T09:00:00.000Z"],
      ),
      vehicleType: "BICYCLE",
    });

    expect(superseded.nationalId).toMatchObject({ outcome: "PENDING", status: "PENDING" });
    expect(superseded.ready).toBe(false);
  });

  it("reports every unmet requirement rather than only the first", () => {
    const result = evaluateCourierApprovalDocuments({
      documents: documents(["NATIONAL_ID", "EXPIRED"], ["DRIVING_LICENCE", "REJECTED"]),
      vehicleType: "TRUCK",
    });

    expect(result.blocking.map((check) => check.type)).toEqual([
      "NATIONAL_ID",
      "SELFIE",
      "DRIVING_LICENCE",
      "VEHICLE_REGISTRATION",
    ]);
    expect(result.blocking.map((check) => check.outcome)).toEqual([
      "EXPIRED",
      "MISSING",
      "REJECTED",
      "MISSING",
    ]);
  });
});

describe("the selfie gate", () => {
  it("is mandatory for every courier", () => {
    const result = evaluateCourierApprovalDocuments({
      documents: documents(["NATIONAL_ID_FRONT", "APPROVED"], ["NATIONAL_ID_BACK", "APPROVED"]),
      vehicleType: "BICYCLE",
    });

    expect(result.selfie).toMatchObject({ mandatory: true, outcome: "MISSING" });
    expect(result.ready).toBe(false);
    expect(result.blocking.map((check) => check.type)).toEqual(["SELFIE"]);
  });

  it.each(["PENDING", "REJECTED", "RESUBMISSION_REQUIRED", "EXPIRED"] as DeliveryDocumentStatus[])(
    "blocks approval while the selfie on file is %s",
    (status) => {
      const result = evaluateCourierApprovalDocuments({
        documents: documents(
          ["NATIONAL_ID_FRONT", "APPROVED"],
          ["NATIONAL_ID_BACK", "APPROVED"],
          ["SELFIE", status],
        ),
        vehicleType: "BICYCLE",
      });

      expect(result.selfie).toMatchObject({ mandatory: true, outcome: outcomeOfStatus(status) });
      expect(result.ready).toBe(false);
    },
  );

  it("allows approval once the newest selfie is approved", () => {
    const result = evaluateCourierApprovalDocuments({
      documents: dated(
        ["NATIONAL_ID_FRONT", "APPROVED", "2026-12-05T09:00:00.000Z"],
        ["NATIONAL_ID_BACK", "APPROVED", "2026-12-05T09:00:00.000Z"],
        ["SELFIE", "APPROVED", "2026-12-05T09:00:00.000Z"],
      ),
      vehicleType: "BICYCLE",
    });

    expect(result.selfie).toMatchObject({ outcome: "SATISFIED", status: "APPROVED" });
    expect(result.ready).toBe(true);
  });

  it("does not let a rejected selfie outlive the one that replaced it", () => {
    const result = evaluateCourierApprovalDocuments({
      documents: dated(
        ["NATIONAL_ID_FRONT", "APPROVED", "2026-12-01T09:00:00.000Z"],
        ["NATIONAL_ID_BACK", "APPROVED", "2026-12-01T09:00:00.000Z"],
        ["SELFIE", "REJECTED", "2026-12-01T09:00:00.000Z"],
        ["SELFIE", "APPROVED", "2026-12-05T09:00:00.000Z"],
      ),
      vehicleType: "BICYCLE",
    });

    expect(result.selfie).toMatchObject({ outcome: "SATISFIED", status: "APPROVED" });
    expect(result.ready).toBe(true);
    expect(result.blocking).toEqual([]);
  });

  it("keeps a rejected card side blocking even when a newer selfie is approved", () => {
    const result = evaluateCourierApprovalDocuments({
      documents: dated(
        ["NATIONAL_ID_FRONT", "APPROVED", "2026-12-01T09:00:00.000Z"],
        ["NATIONAL_ID_BACK", "RESUBMISSION_REQUIRED", "2026-12-05T09:00:00.000Z"],
        ["NATIONAL_ID_BACK", "REJECTED", "2026-12-01T09:00:00.000Z"],
        ["SELFIE", "APPROVED", "2026-12-05T09:00:00.000Z"],
      ),
      vehicleType: "BICYCLE",
    });

    expect(result.nationalId).toMatchObject({
      type: "NATIONAL_ID_BACK",
      mandatory: true,
      outcome: "RESUBMISSION_REQUIRED",
    });
    expect(result.ready).toBe(false);
    expect(result.blocking.map((check) => check.type)).toEqual(["NATIONAL_ID_BACK"]);
  });
});

describe("a recorded selfie skip", () => {
  const CARD_SIDES = [
    ["NATIONAL_ID_FRONT", "APPROVED"],
    ["NATIONAL_ID_BACK", "APPROVED"],
  ] as const satisfies readonly (readonly [DeliveryDocumentType, DeliveryDocumentStatus])[];

  it("reports SKIPPED instead of MISSING and lets everything else decide approval", () => {
    const result = evaluateCourierApprovalDocuments({
      documents: documents(...CARD_SIDES),
      vehicleType: "BICYCLE",
      selfieSkipped: true,
    });

    expect(result.selfie).toEqual({
      type: "SELFIE",
      mandatory: true,
      outcome: "SKIPPED",
      status: null,
    });
    expect(result.blocking).toEqual([]);
    expect(result.ready).toBe(true);
  });

  it("waives nothing but the selfie slot", () => {
    const result = evaluateCourierApprovalDocuments({
      documents: documents(...CARD_SIDES),
      vehicleType: "MOTORCYCLE",
      selfieSkipped: true,
    });

    expect(result.ready).toBe(false);
    expect(result.blocking.map((check) => check.type)).toEqual([
      "DRIVING_LICENCE",
      "VEHICLE_REGISTRATION",
    ]);
  });

  it("still judges a selfie that exists by its stored status", () => {
    const result = evaluateCourierApprovalDocuments({
      documents: documents(...CARD_SIDES, ["SELFIE", "PENDING"]),
      vehicleType: "BICYCLE",
      selfieSkipped: true,
    });

    expect(result.selfie).toMatchObject({ outcome: "PENDING", status: "PENDING" });
    expect(result.ready).toBe(false);
  });

  it("reports MISSING, not SKIPPED, when no skip was recorded", () => {
    const result = evaluateCourierApprovalDocuments({
      documents: documents(...CARD_SIDES),
      vehicleType: "BICYCLE",
    });

    expect(result.selfie).toMatchObject({ outcome: "MISSING", status: null });
    expect(result.ready).toBe(false);
  });
});

describe("identity slots inside the approval gate", () => {
  it("accepts both approved card sides plus an approved selfie", () => {
    const result = evaluateCourierApprovalDocuments({
      documents: documents(...VERIFIED_IDENTITY),
      vehicleType: "BICYCLE",
    });

    expect(result.nationalId).toMatchObject({ outcome: "SATISFIED", status: "APPROVED" });
    expect(result.ready).toBe(true);
  });

  it("blocks while only one side of the card is approved", () => {
    const result = evaluateCourierApprovalDocuments({
      documents: documents(
        ["NATIONAL_ID_FRONT", "APPROVED"],
        ["NATIONAL_ID_BACK", "PENDING"],
        ["SELFIE", "APPROVED"],
      ),
      vehicleType: "BICYCLE",
    });

    expect(result.nationalId).toMatchObject({ mandatory: true, outcome: "PENDING" });
    expect(result.ready).toBe(false);
  });

  it("reports the more blocking side when the two differ", () => {
    const result = evaluateCourierApprovalDocuments({
      documents: documents(
        ["NATIONAL_ID_FRONT", "PENDING"],
        ["NATIONAL_ID_BACK", "REJECTED"],
        ["SELFIE", "APPROVED"],
      ),
      vehicleType: "BICYCLE",
    });

    expect(result.nationalId).toMatchObject({
      type: "NATIONAL_ID_BACK",
      outcome: "REJECTED",
    });
  });

  it("keeps an approved legacy single image valid next to new captures", () => {
    const result = evaluateCourierApprovalDocuments({
      documents: documents(["NATIONAL_ID", "APPROVED"], ["SELFIE", "EXPIRED"]),
      vehicleType: "MOTORCYCLE",
    });

    expect(result.nationalId.outcome).toBe("SATISFIED");
    // The legacy image proves the card only; the selfie and the motor-vehicle
    // paperwork are still outstanding.
    expect(result.blocking.map((check) => check.type)).toEqual([
      "SELFIE",
      "DRIVING_LICENCE",
      "VEHICLE_REGISTRATION",
    ]);
    expect(result.ready).toBe(false);
  });

  it("treats a resubmitted legacy image by its newest copy", () => {
    const result = evaluateCourierApprovalDocuments({
      documents: dated(
        ["NATIONAL_ID", "APPROVED", "2026-11-01T09:00:00.000Z"],
        ["NATIONAL_ID", "PENDING", "2026-12-01T09:00:00.000Z"],
        ["SELFIE", "APPROVED", "2026-12-01T09:00:00.000Z"],
      ),
      vehicleType: "BICYCLE",
    });

    expect(result.nationalId).toMatchObject({ type: "NATIONAL_ID", outcome: "PENDING" });
    expect(result.ready).toBe(false);
  });
});

describe("the vehicle authorization gate", () => {
  const CAR_PAPERWORK = [
    ["NATIONAL_ID_FRONT", "APPROVED"],
    ["NATIONAL_ID_BACK", "APPROVED"],
    ["SELFIE", "APPROVED"],
    ["DRIVING_LICENCE", "APPROVED"],
    ["VEHICLE_REGISTRATION", "APPROVED"],
  ] as const satisfies readonly (readonly [DeliveryDocumentType, DeliveryDocumentStatus])[];

  function withOwner(ownerType: VehicleOwnerType | null) {
    return evaluateCourierApprovalDocuments({
      documents: documents(...CAR_PAPERWORK),
      vehicleType: "CAR",
      ownerType,
    });
  }

  it("demands an authorization letter only when the vehicle belongs to somebody else", () => {
    expect(withOwner("SELF").vehicleAuthorization).toMatchObject({
      mandatory: false,
      outcome: "MISSING",
    });
    expect(withOwner("SELF").ready).toBe(true);

    for (const ownerType of ["OTHER_PERSON", "OTHER_COMPANY"] as VehicleOwnerType[]) {
      const borrowed = withOwner(ownerType);
      expect(borrowed.vehicleAuthorization).toMatchObject({
        type: "VEHICLE_AUTHORIZATION",
        mandatory: true,
        outcome: "MISSING",
      });
      expect(borrowed.ready).toBe(false);
      expect(borrowed.blocking.map((check) => check.type)).toEqual(["VEHICLE_AUTHORIZATION"]);
    }
  });

  it("treats an unknown owner (a legacy vehicle row) as self-owned", () => {
    const legacy = withOwner(null);
    expect(legacy.vehicleAuthorization.mandatory).toBe(false);
    expect(legacy.ready).toBe(true);
  });

  it("clears the requirement once the newest authorization is approved", () => {
    const result = evaluateCourierApprovalDocuments({
      documents: dated(
        ...(CAR_PAPERWORK.map(
          ([type, status]) => [type, status, "2026-12-01T09:00:00.000Z"] as const,
        ) satisfies readonly (readonly [DeliveryDocumentType, DeliveryDocumentStatus, string])[]),
        ["VEHICLE_AUTHORIZATION", "REJECTED", "2026-12-01T09:00:00.000Z"],
        ["VEHICLE_AUTHORIZATION", "APPROVED", "2026-12-05T09:00:00.000Z"],
      ),
      vehicleType: "CAR",
      ownerType: "OTHER_COMPANY",
    });

    expect(result.vehicleAuthorization).toMatchObject({ outcome: "SATISFIED", status: "APPROVED" });
    expect(result.ready).toBe(true);
  });
});

describe("evaluateSellerManagedApprovalDocuments", () => {
  it("reads exactly two mandatory items: the NIDA document and the selfie", () => {
    const result = evaluateSellerManagedApprovalDocuments({
      documents: documents(...VERIFIED_IDENTITY),
    });
    expect(result.checks.map((check) => check.type)).toEqual(["NATIONAL_ID", "SELFIE"]);
    expect(result.ready).toBe(true);
  });

  it("is decision-ready on submitted captures, because the owning seller is the reviewer", () => {
    const result = evaluateSellerManagedApprovalDocuments({
      documents: documents(
        ["NATIONAL_ID_FRONT", "PENDING"],
        ["NATIONAL_ID_BACK", "PENDING"],
        ["SELFIE", "PENDING"],
      ),
    });
    expect(result.ready).toBe(true);
    expect(result.nationalId.outcome).toBe("PENDING");
    expect(result.selfie.outcome).toBe("PENDING");
  });

  it("blocks a missing, refused or expired capture", () => {
    const missingSelfie = evaluateSellerManagedApprovalDocuments({
      documents: documents(["NATIONAL_ID", "PENDING"]),
    });
    expect(missingSelfie.ready).toBe(false);
    expect(missingSelfie.blocking.map((check) => check.type)).toEqual(["SELFIE"]);

    const refusedCard = evaluateSellerManagedApprovalDocuments({
      documents: documents(
        ["NATIONAL_ID_FRONT", "REJECTED"],
        ["NATIONAL_ID_BACK", "APPROVED"],
        ["SELFIE", "PENDING"],
      ),
    });
    expect(refusedCard.ready).toBe(false);
    expect(refusedCard.blocking.map((check) => check.type)).toEqual(["NATIONAL_ID_FRONT"]);

    const expired = evaluateSellerManagedApprovalDocuments({
      documents: documents(["NATIONAL_ID", "EXPIRED"], ["SELFIE", "RESUBMISSION_REQUIRED"]),
    });
    expect(expired.ready).toBe(false);
    expect(expired.blocking).toHaveLength(2);
  });

  it("accepts the legacy single card image as the NIDA document", () => {
    const result = evaluateSellerManagedApprovalDocuments({
      documents: documents(["NATIONAL_ID", "PENDING"], ["SELFIE", "PENDING"]),
    });
    expect(result.nationalId.outcome).toBe("PENDING");
    expect(result.ready).toBe(true);
  });

  it("reports the outstanding face when only one side is cleared", () => {
    const result = evaluateSellerManagedApprovalDocuments({
      documents: documents(["NATIONAL_ID_FRONT", "APPROVED"], ["SELFIE", "APPROVED"]),
    });
    expect(result.nationalId).toMatchObject({ type: "NATIONAL_ID_BACK", outcome: "MISSING" });
    expect(result.ready).toBe(false);
  });

  it("judges the newest capture, so a resubmission answers a rejection", () => {
    const result = evaluateSellerManagedApprovalDocuments({
      documents: dated(
        ["NATIONAL_ID", "REJECTED", "2026-12-01T09:00:00.000Z"],
        ["NATIONAL_ID", "PENDING", "2026-12-05T09:00:00.000Z"],
        ["SELFIE", "PENDING", "2026-12-05T09:10:00.000Z"],
      ),
    });
    expect(result.ready).toBe(true);
  });

  it("never demands licence, vehicle or authorization paperwork", () => {
    const result = evaluateSellerManagedApprovalDocuments({
      documents: documents(...VERIFIED_IDENTITY),
      // @ts-expect-error the seller-managed evaluator deliberately takes no vehicle answers
      vehicleType: "TRUCK",
      ownerType: "OTHER_COMPANY",
    });
    for (const check of result.checks) {
      expect(["NATIONAL_ID", "NATIONAL_ID_FRONT", "NATIONAL_ID_BACK", "SELFIE"]).toContain(
        check.type,
      );
    }
  });
});

describe("evaluateApprovalForSource", () => {
  it("routes a seller-managed driver to the NIDA-and-selfie rule", () => {
    const result = evaluateApprovalForSource({
      registrationSource: "SELLER_MANAGED",
      documents: documents(["NATIONAL_ID", "PENDING"], ["SELFIE", "PENDING"]),
      // Vehicle answers must be ignored on this route, not allowed to add demands.
      vehicleType: "TRUCK",
      ownerType: "OTHER_COMPANY",
    });

    expect(result.ready).toBe(true);
    expect(result.vehicleAuthorization).toBeNull();
    expect(result.checks.map((check) => check.type)).toEqual(["NATIONAL_ID", "SELFIE"]);
  });

  it("still demands approved captures on the seller-managed route when one is refused", () => {
    const result = evaluateApprovalForSource({
      registrationSource: "SELLER_MANAGED",
      documents: documents(["NATIONAL_ID", "APPROVED"], ["SELFIE", "REJECTED"]),
    });

    expect(result.ready).toBe(false);
    expect(result.blocking).toEqual([
      expect.objectContaining({ type: "SELFIE", outcome: "REJECTED" }),
    ]);
  });

  it("routes an independent applicant to the full vehicle-aware rule", () => {
    const result = evaluateApprovalForSource({
      registrationSource: "INDEPENDENT",
      documents: documents(...VERIFIED_IDENTITY),
      vehicleType: "MOTORCYCLE",
    });

    expect(result.ready).toBe(false);
    expect(result.vehicleAuthorization).toEqual(
      expect.objectContaining({ type: "VEHICLE_AUTHORIZATION" }),
    );
    expect(result.blocking.map((check) => check.type).sort()).toEqual([
      "DRIVING_LICENCE",
      "VEHICLE_REGISTRATION",
    ]);
  });

  it("accepts an independent bicycle courier with approved identity", () => {
    const result = evaluateApprovalForSource({
      registrationSource: "INDEPENDENT",
      documents: documents(...VERIFIED_IDENTITY),
      vehicleType: "BICYCLE",
    });

    expect(result.ready).toBe(true);
    expect(result.nationalId.outcome).toBe("SATISFIED");
    expect(result.selfie.outcome).toBe("SATISFIED");
  });
});
