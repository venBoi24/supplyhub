// @vitest-environment node

import { describe, expect, it } from "vitest";

import {
  IDENTITY_SLOTS,
  IDENTITY_UPLOAD_FIELDS,
  evaluateIdentitySubmission,
  hasPendingIdentityCapture,
  identityBlocksNewAssignments,
  identityProven,
  identityReviewState,
  isIdentitySlotType,
  supersededIdentityDocumentIds,
} from "@/features/delivery/identity-rules";
import type { DeliveryDocumentStatus, DeliveryDocumentType } from "@/generated/prisma/enums";

function rows(...entries: readonly (readonly [DeliveryDocumentType, DeliveryDocumentStatus])[]) {
  return entries.map(([type, status]) => ({ type, status }));
}

describe("identity slots", () => {
  it("lists the three manual captures in courier-facing order", () => {
    expect(IDENTITY_SLOTS.map((slot) => slot.type)).toEqual([
      "NATIONAL_ID_FRONT",
      "NATIONAL_ID_BACK",
      "SELFIE",
    ]);
    expect(IDENTITY_SLOTS.every((slot) => slot.required)).toBe(true);
  });

  it("names the form field each capture is submitted under", () => {
    expect(IDENTITY_UPLOAD_FIELDS.map((entry) => entry.field)).toEqual(["front", "back", "selfie"]);
    expect(IDENTITY_UPLOAD_FIELDS.map((entry) => entry.type)).toEqual(
      IDENTITY_SLOTS.map((slot) => slot.type),
    );
  });

  it("does not treat the legacy flat National ID as a slot", () => {
    expect(isIdentitySlotType("NATIONAL_ID")).toBe(false);
    expect(isIdentitySlotType("NIDA_CARD")).toBe(false);
    expect(isIdentitySlotType("SELFIE")).toBe(true);
  });
});

describe("identityProven", () => {
  it("accepts an approved legacy single image without demanding both sides", () => {
    expect(identityProven(rows(["NATIONAL_ID", "APPROVED"]))).toBe(true);
  });

  it("accepts both card sides once they are approved together", () => {
    expect(
      identityProven(rows(["NATIONAL_ID_FRONT", "APPROVED"], ["NATIONAL_ID_BACK", "APPROVED"])),
    ).toBe(true);
  });

  it("stays unproven while either side still awaits a decision", () => {
    expect(
      identityProven(rows(["NATIONAL_ID_FRONT", "APPROVED"], ["NATIONAL_ID_BACK", "PENDING"])),
    ).toBe(false);
  });

  it("is stricter than the old rule: a pending legacy image proves nothing", () => {
    expect(identityProven(rows(["NATIONAL_ID", "PENDING"]))).toBe(false);
    expect(identityProven(rows())).toBe(false);
  });
});

describe("evaluateIdentitySubmission", () => {
  it("reports every slot that has nothing on file", () => {
    const submission = evaluateIdentitySubmission(rows());

    expect(submission.complete).toBe(false);
    expect(submission.missing).toEqual(["NATIONAL_ID_FRONT", "NATIONAL_ID_BACK", "SELFIE"]);
    expect(submission.legacyIdentityPresent).toBe(false);
  });

  it("counts a slot as captured even when its newest decision was rejected", () => {
    const submission = evaluateIdentitySubmission(rows(["SELFIE", "REJECTED"]));

    const selfie = submission.slots.find((entry) => entry.slot.type === "SELFIE");
    expect(selfie?.captured).toBe(true);
    expect(selfie?.approved).toBe(false);
    expect(selfie?.status).toBe("REJECTED");
    expect(submission.complete).toBe(false);
    expect(submission.missing).toEqual(["NATIONAL_ID_FRONT", "NATIONAL_ID_BACK"]);
  });

  it("prefers the actionable status when a slot was resubmitted", () => {
    const submission = evaluateIdentitySubmission(
      rows(["SELFIE", "REJECTED"], ["SELFIE", "PENDING"], ["SELFIE", "APPROVED"]),
    );

    const selfie = submission.slots.find((entry) => entry.slot.type === "SELFIE");
    expect(selfie?.status).toBe("APPROVED");
    expect(selfie?.approved).toBe(true);
  });
});

describe("identityReviewState", () => {
  it("is not started when nothing was captured and no legacy identity exists", () => {
    expect(identityReviewState(rows())).toBe("not_started");
  });

  it("keeps a courier on an approved legacy image verified", () => {
    expect(identityReviewState(rows(["NATIONAL_ID", "APPROVED"]))).toBe("verified");
  });

  it("waits for a manual decision once the set is submitted", () => {
    expect(
      identityReviewState(
        rows(
          ["NATIONAL_ID_FRONT", "PENDING"],
          ["NATIONAL_ID_BACK", "PENDING"],
          ["SELFIE", "PENDING"],
        ),
      ),
    ).toBe("pending_review");
  });

  it.each(["REJECTED", "RESUBMISSION_REQUIRED", "EXPIRED"] as DeliveryDocumentStatus[])(
    "asks the courier for attention when a capture is %s",
    (status) => {
      expect(
        identityReviewState(
          rows(
            ["NATIONAL_ID_FRONT", "APPROVED"],
            ["NATIONAL_ID_BACK", "APPROVED"],
            ["SELFIE", status],
          ),
        ),
      ).toBe("needs_attention");
    },
  );

  it("is verified only when every capture on file is approved", () => {
    expect(
      identityReviewState(
        rows(
          ["NATIONAL_ID_FRONT", "APPROVED"],
          ["NATIONAL_ID_BACK", "APPROVED"],
          ["SELFIE", "APPROVED"],
        ),
      ),
    ).toBe("verified");
  });

  it("ignores documents outside the identity slots", () => {
    expect(identityReviewState(rows(["VEHICLE_REGISTRATION", "REJECTED"]))).toBe("not_started");
  });

  it("lets a fresh submission supersede the decision it replaced", () => {
    const earlier = new Date("2026-12-01T09:00:00.000Z");
    const later = new Date("2026-12-05T09:00:00.000Z");
    const resubmitted: {
      type: DeliveryDocumentType;
      status: DeliveryDocumentStatus;
      createdAt: Date;
    }[] = [
      { type: "NATIONAL_ID_BACK", status: "RESUBMISSION_REQUIRED", createdAt: earlier },
      { type: "NATIONAL_ID_FRONT", status: "PENDING", createdAt: later },
      { type: "NATIONAL_ID_BACK", status: "PENDING", createdAt: later },
      { type: "SELFIE", status: "PENDING", createdAt: later },
    ];

    // The rejected scan stays on file as history, but it no longer describes the set.
    expect(identityReviewState(resubmitted)).toBe("pending_review");

    resubmitted.forEach((document) => {
      if (document.createdAt === later) document.status = "APPROVED";
    });
    expect(identityReviewState(resubmitted)).toBe("verified");
  });
});

describe("identityBlocksNewAssignments", () => {
  it("blocks while a capture awaits review or needs attention", () => {
    const set: [DeliveryDocumentType, DeliveryDocumentStatus][] = [
      ["NATIONAL_ID_FRONT", "APPROVED"],
      ["NATIONAL_ID_BACK", "APPROVED"],
    ];
    expect(identityBlocksNewAssignments(rows(...set, ["SELFIE", "APPROVED"]))).toBe(false);
    expect(identityBlocksNewAssignments(rows(...set, ["SELFIE", "PENDING"]))).toBe(true);
    expect(identityBlocksNewAssignments(rows(...set, ["SELFIE", "REJECTED"]))).toBe(true);
    expect(identityBlocksNewAssignments(rows(...set, ["SELFIE", "RESUBMISSION_REQUIRED"]))).toBe(
      true,
    );
  });

  it("blocks an identity that was never proven", () => {
    expect(identityBlocksNewAssignments(rows())).toBe(true);
    expect(identityBlocksNewAssignments(rows(["NATIONAL_ID_FRONT", "APPROVED"]))).toBe(true);
  });

  it("keeps a courier on an approved legacy image unblocked", () => {
    expect(identityBlocksNewAssignments(rows(["NATIONAL_ID", "APPROVED"]))).toBe(false);
  });

  it("judges the newest capture only", () => {
    const earlier = new Date("2026-12-01T09:00:00.000Z");
    const later = new Date("2026-12-05T09:00:00.000Z");
    const documents = [
      { type: "SELFIE" as const, status: "REJECTED" as const, createdAt: earlier },
      { type: "SELFIE" as const, status: "APPROVED" as const, createdAt: later },
      { type: "NATIONAL_ID_FRONT" as const, status: "APPROVED" as const, createdAt: earlier },
      { type: "NATIONAL_ID_BACK" as const, status: "APPROVED" as const, createdAt: earlier },
    ];
    expect(identityBlocksNewAssignments(documents)).toBe(false);

    const [rejectedSelfie, approvedSelfie] = documents;
    if (!rejectedSelfie || !approvedSelfie) throw new Error("fixture incomplete");
    rejectedSelfie.createdAt = later;
    approvedSelfie.createdAt = earlier;
    expect(identityBlocksNewAssignments(documents)).toBe(true);
  });
});

describe("supersededIdentityDocumentIds", () => {
  const earlier = new Date("2026-12-01T09:00:00.000Z");
  const later = new Date("2026-12-05T09:00:00.000Z");
  const capture = (
    id: string,
    type: DeliveryDocumentType,
    status: DeliveryDocumentStatus,
    createdAt: Date,
  ) => ({ id, type, status, createdAt });

  it("marks every capture a newer capture of the same slot replaced", () => {
    const superseded = supersededIdentityDocumentIds([
      capture("front-old", "NATIONAL_ID_FRONT", "APPROVED", earlier),
      capture("front-new", "NATIONAL_ID_FRONT", "PENDING", later),
      capture("back", "NATIONAL_ID_BACK", "APPROVED", earlier),
      capture("selfie", "SELFIE", "APPROVED", earlier),
    ]);

    expect([...superseded]).toEqual(["front-old"]);
  });

  it("gives the same answer whichever order the rows arrive in", () => {
    const rows = [
      capture("back", "NATIONAL_ID_BACK", "APPROVED", earlier),
      capture("front-new", "NATIONAL_ID_FRONT", "PENDING", later),
      capture("selfie-old", "SELFIE", "REJECTED", earlier),
      capture("front-old", "NATIONAL_ID_FRONT", "APPROVED", earlier),
      capture("selfie-new", "SELFIE", "PENDING", later),
    ];

    const expected = ["front-old", "selfie-old"];
    expect([...supersededIdentityDocumentIds(rows)].sort()).toEqual(expected);
    expect(
      [...supersededIdentityDocumentIds([...rows].reverse()).entries()].map(([id]) => id).sort(),
    ).toEqual(expected);
  });

  it("keeps the newest legacy National ID when several were uploaded", () => {
    expect([
      ...supersededIdentityDocumentIds([
        capture("legacy-old", "NATIONAL_ID", "REJECTED", earlier),
        capture("legacy-new", "NATIONAL_ID", "APPROVED", later),
      ]),
    ]).toEqual(["legacy-old"]);
  });

  it("ignores documents outside the identity set", () => {
    expect([
      ...supersededIdentityDocumentIds([
        capture("licence-old", "DRIVING_LICENCE", "REJECTED", earlier),
        capture("licence-new", "DRIVING_LICENCE", "APPROVED", later),
      ]),
    ]).toEqual([]);
  });
});

describe("hasPendingIdentityCapture", () => {
  const dated = (
    entries: readonly (readonly [DeliveryDocumentType, DeliveryDocumentStatus, string])[],
  ) =>
    entries.map(([type, status, at]) => ({
      type,
      status,
      createdAt: new Date(at),
    }));

  it("keeps a live submission in the review queue", () => {
    expect(
      hasPendingIdentityCapture(
        dated([
          ["NATIONAL_ID_FRONT", "PENDING", "2026-12-05T09:00:00.000Z"],
          ["NATIONAL_ID_BACK", "APPROVED", "2026-12-05T09:00:00.000Z"],
          ["SELFIE", "APPROVED", "2026-12-05T09:00:00.000Z"],
        ]),
      ),
    ).toBe(true);
  });

  it("drops an application whose only pending copy was resubmitted over", () => {
    expect(
      hasPendingIdentityCapture(
        dated([
          ["SELFIE", "PENDING", "2026-12-01T09:00:00.000Z"],
          ["NATIONAL_ID_FRONT", "APPROVED", "2026-12-05T09:00:00.000Z"],
          ["NATIONAL_ID_BACK", "APPROVED", "2026-12-05T09:00:00.000Z"],
          ["SELFIE", "APPROVED", "2026-12-05T09:00:00.000Z"],
        ]),
      ),
    ).toBe(false);
  });

  it("is false when nothing was ever captured", () => {
    expect(hasPendingIdentityCapture(rows(["NATIONAL_ID", "PENDING"]))).toBe(false);
  });
});
