// @vitest-environment node

import { describe, expect, it } from "vitest";

import {
  VERIFICATION_SLOTS,
  acceptForSlot,
  canPublishProducts,
  canReadStudio,
  currentVerificationDocuments,
  evaluateVerificationProgress,
  isDraftDocument,
  isUnderReview,
  isVerificationSlotField,
  needsResubmission,
  selfieRouteFor,
  slotFieldForType,
  slotRequirementLabel,
  verificationHandoffHref,
  verificationPhaseOf,
  type VerificationDocumentLike,
  type VerificationVendorState,
} from "@/features/vendors/verification";
import { qrMatrix, qrPathData } from "@/lib/security/qr";

/**
 * The rules the seller verification wizard is built on, tested without a database or a browser.
 *
 * These are the decisions a wrong copy of the code gets wrong quietly: whether the card back is
 * owed, whether an old scan counts, whether a desktop is offered its own webcam, and whether a
 * sent-back capture can be submitted again untouched. Everything here is pure, so a regression
 * fails in milliseconds instead of waiting for someone to notice on a phone.
 */

// The two shapes the wizard is written against, in the states the database actually holds after
// the verification-status migration: a shop still assembling its pack, and a pack with the review
// team. `SUBMITTED`/`PENDING` spellings are legacy rows and get their own tests below.
const DRAFT_VENDOR: VerificationVendorState = {
  status: "ONBOARDING",
  verificationStatus: "NOT_SUBMITTED",
  verificationSubmittedAt: null,
};

const SUBMITTED_VENDOR: VerificationVendorState = {
  status: "PENDING",
  verificationStatus: "PENDING_REVIEW",
  verificationSubmittedAt: new Date("2026-12-08T08:00:00.000Z"),
};

const RESUBMISSION_VENDOR: VerificationVendorState = {
  status: "ONBOARDING",
  verificationStatus: "RESUBMISSION_REQUIRED",
  verificationSubmittedAt: null,
};

const APPROVED_VENDOR: VerificationVendorState = {
  status: "APPROVED",
  verificationStatus: "APPROVED",
  verificationSubmittedAt: new Date("2026-12-01T08:00:00.000Z"),
};

function capture(
  overrides: Partial<VerificationDocumentLike> & Pick<VerificationDocumentLike, "id" | "type">,
): VerificationDocumentLike {
  return {
    contentType: "image/jpeg",
    byteSize: 200_000,
    status: "PENDING",
    reviewNote: null,
    createdAt: new Date("2026-12-08T07:00:00.000Z"),
    ...overrides,
  };
}

describe("verification slots", () => {
  it("asks for the card front, the licence and the face, and treats the card back as conditional", () => {
    expect(VERIFICATION_SLOTS.nidaFront.required).toBe(true);
    expect(VERIFICATION_SLOTS.businessLicence.required).toBe(true);
    expect(VERIFICATION_SLOTS.selfie.required).toBe(true);
    expect(VERIFICATION_SLOTS.nidaBack.required).toBe(false);
    expect(VERIFICATION_SLOTS.nidaBack.requiredWhen).toBe("frontIsImage");
  });

  it("lets a document be a PDF but never the face capture", () => {
    expect(acceptForSlot(VERIFICATION_SLOTS.nidaFront)).toContain("application/pdf");
    expect(acceptForSlot(VERIFICATION_SLOTS.selfie)).not.toContain("application/pdf");
    expect(acceptForSlot(VERIFICATION_SLOTS.selfie)).toBe("image/jpeg,image/png,image/webp");
  });

  it("routes a legacy single-sided card to the front slot", () => {
    expect(slotFieldForType("NIDA_CARD")).toBe("nidaFront");
    expect(slotFieldForType("NATIONAL_ID_BACK")).toBe("nidaBack");
    expect(slotFieldForType("TAX_CERTIFICATE")).toBeNull();
  });

  it("accepts only the field names this module owns", () => {
    expect(isVerificationSlotField("selfie")).toBe(true);
    expect(isVerificationSlotField("passport")).toBe(false);
    expect(isVerificationSlotField(undefined)).toBe(false);
  });

  it("calls the conditional back slot recommended rather than required", () => {
    expect(slotRequirementLabel(VERIFICATION_SLOTS.nidaBack)).toBe("studio.onboarding.recommended");
    expect(slotRequirementLabel(VERIFICATION_SLOTS.nidaFront)).toBe("studio.onboarding.required");
  });
});

describe("evaluateVerificationProgress", () => {
  it("starts an empty application with the back of the card optional", () => {
    const progress = evaluateVerificationProgress([], DRAFT_VENDOR);

    expect(progress.ready).toBe(false);
    expect(progress.canSubmit).toBe(false);
    expect(progress.missing).toEqual(["nidaFront", "businessLicence", "selfie"]);
    expect(progress.completedSteps).toBe(0);
    expect(progress.totalSteps).toBe(3);
  });

  it("owes the back of the card once the front is a photograph", () => {
    const progress = evaluateVerificationProgress(
      [capture({ id: "front", type: "NATIONAL_ID_FRONT" })],
      DRAFT_VENDOR,
    );

    expect(progress.missing).toContain("nidaBack");
    expect(progress.steps[0]?.complete).toBe(false);
  });

  it("counts a two-page PDF in the front slot as the whole card", () => {
    const progress = evaluateVerificationProgress(
      [capture({ id: "front", type: "NATIONAL_ID_FRONT", contentType: "application/pdf" })],
      DRAFT_VENDOR,
    );

    expect(progress.missing).not.toContain("nidaBack");
    expect(progress.steps[0]?.complete).toBe(true);
  });

  it("accepts a legacy NIDA card in place of the two modern slots", () => {
    const progress = evaluateVerificationProgress(
      [capture({ id: "legacy", type: "NIDA_CARD" })],
      DRAFT_VENDOR,
    );

    expect(progress.missing).not.toContain("nidaFront");
  });

  it("is ready once the mandatory captures exist", () => {
    const progress = evaluateVerificationProgress(
      [
        capture({ id: "front", type: "NATIONAL_ID_FRONT" }),
        capture({ id: "back", type: "NATIONAL_ID_BACK" }),
        capture({ id: "licence", type: "BUSINESS_LICENCE" }),
        capture({ id: "face", type: "SELFIE" }),
      ],
      DRAFT_VENDOR,
    );

    expect(progress.missing).toEqual([]);
    expect(progress.ready).toBe(true);
    expect(progress.canSubmit).toBe(true);
    expect(progress.completedSteps).toBe(3);
  });

  it("blocks submission while a capture an administrator refused is still in place", () => {
    const progress = evaluateVerificationProgress(
      [
        capture({ id: "front", type: "NATIONAL_ID_FRONT" }),
        capture({ id: "back", type: "NATIONAL_ID_BACK" }),
        capture({ id: "licence", type: "BUSINESS_LICENCE" }),
        capture({ id: "face", type: "SELFIE", status: "RESUBMISSION_REQUIRED" }),
      ],
      DRAFT_VENDOR,
    );

    expect(progress.missing).toEqual([]);
    expect(progress.ready).toBe(true);
    expect(progress.outstanding).toEqual(["selfie"]);
    expect(progress.canSubmit).toBe(false);
    expect(progress.slots.find((slot) => slot.field === "selfie")?.needsAttention).toBe(true);
  });

  it("clears the flag as soon as the refused capture is replaced", () => {
    const progress = evaluateVerificationProgress(
      [
        capture({ id: "refused", type: "SELFIE", status: "REJECTED", createdAt: old }),
        capture({ id: "fresh", type: "SELFIE", createdAt: recent }),
      ],
      DRAFT_VENDOR,
    );

    expect(progress.outstanding).toEqual([]);
    expect(progress.slots.find((slot) => slot.field === "selfie")?.document?.id).toBe("fresh");
  });

  it("shows only the newest row of a slot, so a replaced scan never reappears", () => {
    const current = currentVerificationDocuments([
      capture({ id: "first", type: "SELFIE", createdAt: old }),
      capture({ id: "second", type: "SELFIE", createdAt: recent }),
    ]);

    expect(current.selfie?.id).toBe("second");
    expect(current.nidaFront).toBeNull();
  });

  it("calls a pending row a draft until the whole application is submitted", () => {
    const pending = capture({ id: "face", type: "SELFIE" });

    expect(isDraftDocument(pending, DRAFT_VENDOR)).toBe(true);
    expect(isDraftDocument(pending, SUBMITTED_VENDOR)).toBe(false);
  });

  it("says the review team has the captures once the shop is awaiting a decision", () => {
    const documents = [
      capture({ id: "front", type: "NATIONAL_ID_FRONT" }),
      capture({ id: "face", type: "SELFIE" }),
    ];

    expect(evaluateVerificationProgress(documents, DRAFT_VENDOR).awaitingReview).toBe(false);
    expect(evaluateVerificationProgress(documents, SUBMITTED_VENDOR).awaitingReview).toBe(true);
  });
});

describe("the verification state machine", () => {
  const front = capture({ id: "front", type: "NATIONAL_ID_FRONT" });
  const back = capture({ id: "back", type: "NATIONAL_ID_BACK" });
  const licence = capture({ id: "licence", type: "BUSINESS_LICENCE" });

  it("names exactly one phase for each state a shop can be in", () => {
    expect(verificationPhaseOf(DRAFT_VENDOR)).toBe("NOT_SUBMITTED");
    expect(verificationPhaseOf(SUBMITTED_VENDOR)).toBe("PENDING_REVIEW");
    expect(verificationPhaseOf(RESUBMISSION_VENDOR)).toBe("RESUBMISSION_REQUIRED");
    expect(verificationPhaseOf(APPROVED_VENDOR)).toBe("APPROVED");
    expect(
      verificationPhaseOf({
        status: "ONBOARDING",
        verificationStatus: "REJECTED",
      }),
    ).toBe("REJECTED");
  });

  it("still reads a legacy SUBMITTED row as a pack in review", () => {
    const legacy: VerificationVendorState = {
      status: "PENDING",
      verificationStatus: "SUBMITTED",
      verificationSubmittedAt: null,
    };

    expect(isUnderReview(legacy)).toBe(true);
    expect(verificationPhaseOf(legacy)).toBe("PENDING_REVIEW");
  });

  it("waits for the shop decision as well as the identity decision before trading", () => {
    // An administrator who approved the documents but not the shop has not approved a seller.
    const identityOnly: VerificationVendorState = {
      status: "PENDING",
      verificationStatus: "APPROVED",
      verificationSubmittedAt: null,
    };

    expect(canPublishProducts(identityOnly)).toBe(false);
    expect(verificationPhaseOf(identityOnly)).toBe("PENDING_REVIEW");
    expect(canPublishProducts({ ...APPROVED_VENDOR, status: "SUSPENDED" })).toBe(false);
    expect(canPublishProducts(APPROVED_VENDOR)).toBe(true);
  });

  it("keeps the studio readable for a waiting or refused seller, and not for a suspended shop", () => {
    expect(canReadStudio(SUBMITTED_VENDOR)).toBe(true);
    expect(canReadStudio(RESUBMISSION_VENDOR)).toBe(true);
    expect(
      canReadStudio({
        status: "REJECTED",
        verificationStatus: "REJECTED",
      }),
    ).toBe(true);
    expect(
      canReadStudio({
        status: "APPROVED",
        verificationStatus: "REJECTED",
      }),
    ).toBe(true);
    expect(canReadStudio({ ...APPROVED_VENDOR, status: "SUSPENDED" })).toBe(false);
  });

  it("opens the selfie step again when an administrator sends that capture back", () => {
    const sentBack = [
      front,
      back,
      licence,
      capture({
        id: "face",
        type: "SELFIE",
        status: "RESUBMISSION_REQUIRED",
        reviewNote: "Too blurry to read",
      }),
    ];
    const progress = evaluateVerificationProgress(sentBack, RESUBMISSION_VENDOR);

    expect(needsResubmission(RESUBMISSION_VENDOR)).toBe(true);
    // Nothing is absent, so the wizard is complete; but a refused copy may not be resubmitted as
    // though nothing happened, so the pack cannot go back to the queue untouched.
    expect(progress.missing).toEqual([]);
    expect(progress.ready).toBe(true);
    expect(progress.canSubmit).toBe(false);
    expect(progress.outstanding).toEqual(["selfie"]);
  });

  it("lets the pack be submitted once the refused capture has been replaced", () => {
    const progress = evaluateVerificationProgress(
      [front, back, licence, capture({ id: "fresh", type: "SELFIE" })],
      RESUBMISSION_VENDOR,
    );

    expect(progress.canSubmit).toBe(true);
    expect(progress.outstanding).toEqual([]);
    // The shop is not sitting in the queue, so the new copy reads as the seller's own draft.
    expect(progress.slots.find((entry) => entry.field === "selfie")?.isDraft).toBe(true);
  });
});

describe("selfieRouteFor", () => {
  it("gives a phone in a secure context its own camera", () => {
    expect(selfieRouteFor({ coarsePointer: true, secureContext: true, hasUserMedia: true })).toBe(
      "camera",
    );
  });

  it("sends a laptop to the phone handoff even when it has a webcam", () => {
    expect(selfieRouteFor({ coarsePointer: false, secureContext: true, hasUserMedia: true })).toBe(
      "handoff",
    );
  });

  it("sends a phone reached over plain http to the handoff instead of a camera it cannot open", () => {
    expect(selfieRouteFor({ coarsePointer: true, secureContext: false, hasUserMedia: true })).toBe(
      "handoff",
    );
    expect(selfieRouteFor({ coarsePointer: true, secureContext: true, hasUserMedia: false })).toBe(
      "handoff",
    );
  });
});

describe("verificationHandoffHref", () => {
  it("builds one absolute link without doubling the slash", () => {
    expect(verificationHandoffHref("https://supplyhub.app", "token-1")).toBe(
      "https://supplyhub.app/vendor/onboarding/verification?handoff=token-1",
    );
    expect(verificationHandoffHref("https://supplyhub.app/", "token-1")).toBe(
      "https://supplyhub.app/vendor/onboarding/verification?handoff=token-1",
    );
  });
});

describe("qr rendering", () => {
  it("encodes a handoff link into a square, deterministic grid", () => {
    const value = verificationHandoffHref("https://supplyhub.app", "a".repeat(43) as string);
    const matrix = qrMatrix(value);

    expect(matrix.size).toBeGreaterThanOrEqual(21);
    expect(matrix.dark).toHaveLength(matrix.size * matrix.size);
    expect(qrMatrix(value)).toEqual(matrix);
  });

  it("merges each row into runs and keeps a quiet zone around the grid", () => {
    const { viewBox, darkPath } = qrPathData({
      size: 3,
      dark: [true, true, true, false, true, false, false, false, false],
    });

    expect(viewBox).toBe("0 0 7 7");
    expect(darkPath).toBe("M2 2h3v1h-3zM3 3h1v1h-1z");
  });
});

const old = new Date("2026-12-01T07:00:00.000Z");
const recent = new Date("2026-12-08T07:00:00.000Z");
