// @vitest-environment node

import { describe, expect, it } from "vitest";

import type {
  CourierAccountStatus,
  DeliveryDocumentStatus,
  DeliveryDocumentType,
} from "@/generated/prisma/enums";
import {
  canCourierAcceptOffers,
  computeCourierProfileCompletion,
  courierApplicationLifecycle,
  courierApplicationStage,
  courierCanResubmit,
  courierLifecycleLabelKey,
  courierLifecycleTone,
  getCourierDocumentIssues,
  getCourierVerificationState,
} from "@/features/delivery/courier-status";

type Document = {
  type: DeliveryDocumentType;
  status: DeliveryDocumentStatus;
  reviewNote?: string | null;
};

describe("courier offer eligibility", () => {
  it.each(["PENDING", "REJECTED", "SUSPENDED", "DEACTIVATED"] as CourierAccountStatus[])(
    "does not allow %s couriers to accept offers",
    (status) => {
      expect(canCourierAcceptOffers(status)).toBe(false);
    },
  );

  it("allows only approved couriers to accept offers", () => {
    expect(canCourierAcceptOffers("APPROVED")).toBe(true);
  });

  it("derives the application stage from the account and application status", () => {
    expect(courierApplicationStage("PENDING", "PENDING_REVIEW")).toBe("pending");
    expect(courierApplicationStage("REJECTED", "REJECTED")).toBe("rejected");
    expect(courierApplicationStage("PENDING", "RESUBMISSION_REQUIRED")).toBe("resubmission");
    expect(courierApplicationStage("APPROVED", "APPROVED")).toBe("approved");
    expect(courierApplicationStage("SUSPENDED", "APPROVED")).toBe("suspended");
  });

  it("only allows rejected or changes-requested applications to be resubmitted", () => {
    expect(courierCanResubmit("rejected")).toBe(true);
    expect(courierCanResubmit("resubmission")).toBe(true);
    expect(courierCanResubmit("pending")).toBe(false);
    expect(courierCanResubmit("approved")).toBe(false);
    expect(courierCanResubmit("suspended")).toBe(false);
  });
});

describe("courier application lifecycle", () => {
  it("reads an unsubmitted draft as not submitted, never as pending review", () => {
    // The old contradictory pair: profile PENDING rendered as "Pending review" beside a DRAFT
    // application. The lifecycle collapses them into one honest label.
    expect(courierApplicationLifecycle("PENDING", "DRAFT")).toBe("not_submitted");
    expect(courierApplicationLifecycle("PENDING", null)).toBe("not_submitted");
  });

  it("reads a submitted application as submitted regardless of whether review started", () => {
    expect(courierApplicationLifecycle("PENDING", "PENDING_REVIEW")).toBe("submitted");
    expect(courierApplicationLifecycle("PENDING", "UNDER_REVIEW")).toBe("submitted");
  });

  it("carries every terminal and account-level decision through", () => {
    expect(courierApplicationLifecycle("APPROVED", "APPROVED")).toBe("approved");
    expect(courierApplicationLifecycle("REJECTED", "REJECTED")).toBe("rejected");
    expect(courierApplicationLifecycle("PENDING", "RESUBMISSION_REQUIRED")).toBe("resubmission");
    expect(courierApplicationLifecycle("SUSPENDED", "APPROVED")).toBe("suspended");
    expect(courierApplicationLifecycle("DEACTIVATED", "APPROVED")).toBe("deactivated");
  });

  it("names the reviewer for a seller-managed submission", () => {
    expect(courierLifecycleLabelKey("submitted", "SELLER_MANAGED")).toBe(
      "delivery.lifecycle.submittedForSeller",
    );
    expect(courierLifecycleLabelKey("submitted", "INDEPENDENT")).toBe(
      "delivery.lifecycle.submittedForReview",
    );
    expect(courierLifecycleLabelKey("submitted", null)).toBe(
      "delivery.lifecycle.submittedForReview",
    );
  });

  it("maps each lifecycle onto its badge tone", () => {
    expect(courierLifecycleTone("approved")).toBe("success");
    expect(courierLifecycleTone("submitted")).toBe("accent");
    expect(courierLifecycleTone("resubmission")).toBe("clay");
    expect(courierLifecycleTone("rejected")).toBe("danger");
    expect(courierLifecycleTone("suspended")).toBe("danger");
    expect(courierLifecycleTone("not_submitted")).toBe("neutral");
    expect(courierLifecycleTone("deactivated")).toBe("neutral");
  });
});

describe("courier profile completion", () => {
  it("reports every missing required detail for an empty profile", () => {
    const completion = computeCourierProfileCompletion({});

    expect(completion.completed).toBe(0);
    expect(completion.total).toBe(7);
    expect(completion.percent).toBe(0);
    expect(completion.missing).toEqual([
      "legalName",
      "phone",
      "residentialAddress",
      "region",
      "district",
      "vehicleType",
      "nationalIdDocument",
    ]);
  });

  it("counts submitted details and a usable national ID", () => {
    const completion = computeCourierProfileCompletion({
      legalName: "Amina Juma",
      phone: "+255754123456",
      residentialAddress: "12 Market Street",
      region: "Dar es Salaam",
      district: "Kinondoni",
      vehicle: { type: "MOTORCYCLE" },
      documents: [{ type: "NATIONAL_ID", status: "PENDING" }],
    });

    expect(completion).toEqual({
      completed: 7,
      total: 7,
      percent: 100,
      missing: [],
    });
  });

  it("does not count a rejected national ID as complete", () => {
    const completion = computeCourierProfileCompletion({
      legalName: "Amina Juma",
      phone: "+255754123456",
      residentialAddress: "12 Market Street",
      region: "Dar es Salaam",
      district: "Kinondoni",
      vehicle: { type: "MOTORCYCLE" },
      documents: [{ type: "NATIONAL_ID", status: "REJECTED" }],
    });

    expect(completion.missing).toEqual(["nationalIdDocument"]);
  });
});

describe("courier document status", () => {
  it("reports no documents separately from missing required documents", () => {
    expect(getCourierVerificationState([])).toBe("not_submitted");
    expect(getCourierVerificationState([{ type: "VEHICLE_PHOTO", status: "PENDING" }])).toBe(
      "missing_required",
    );
  });

  it("reports review attention and verification without implying account approval", () => {
    const pending: Document[] = [{ type: "NATIONAL_ID", status: "PENDING" }];
    const verified: Document[] = [{ type: "NATIONAL_ID", status: "APPROVED" }];
    const rejected: Document[] = [{ type: "NATIONAL_ID", status: "REJECTED" }];

    expect(getCourierVerificationState(pending)).toBe("pending");
    expect(getCourierVerificationState(verified)).toBe("verified");
    expect(getCourierVerificationState(rejected)).toBe("needs_attention");
  });

  it("lists missing and rejected documents with their reviewer note", () => {
    const issues = getCourierDocumentIssues([
      {
        type: "NATIONAL_ID",
        status: "REJECTED",
        reviewNote: "The scan is unreadable.",
      },
    ]);

    expect(issues.missing).toEqual([]);
    expect(issues.needsAttention).toEqual([
      {
        type: "NATIONAL_ID",
        status: "REJECTED",
        reviewNote: "The scan is unreadable.",
      },
    ]);

    // An empty file asks for both card sides; the selfie is part of the same
    // submission but is not a document the reviewer marks missing.
    expect(getCourierDocumentIssues([])).toEqual({
      missing: ["NATIONAL_ID_FRONT", "NATIONAL_ID_BACK"],
      needsAttention: [],
    });
  });
});
