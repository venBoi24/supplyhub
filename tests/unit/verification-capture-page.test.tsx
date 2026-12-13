// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { handoffAction, submitAction, router } = vi.hoisted(() => ({
  handoffAction: vi.fn(),
  submitAction: vi.fn(),
  router: { push: vi.fn(), refresh: vi.fn() },
}));

vi.mock("@/features/vendors/onboarding-actions", () => ({
  createVerificationHandoffAction: handoffAction,
  submitSellerVerificationAction: submitAction,
}));
// Keys instead of copy, so the assertions describe which slot the page chose to show.
vi.mock("@/i18n/client", () => ({
  useT: () => (key: string) => key,
  useI18n: () => ({ formatDate: (value: unknown) => String(value) }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { VerificationCaptureStep } from "@/components/vendor/verification-capture-step";
import {
  VERIFICATION_STEPS,
  type VerificationDocumentLike,
  type VerificationStepId,
  type VerificationVendorState,
} from "@/features/vendors/verification";

/**
 * Step four as pages rather than panels.
 *
 * The wizard used to keep all four panels in one component and switch them with a number in state,
 * which is exactly the thing the seller flow was asked to stop doing. These are the two properties
 * that make an address a step: the page only ever shows the captures it owns, and the only ways off
 * it are the neighbouring addresses. The upload path itself is tested by the handoff watch spec.
 */

const vendor: VerificationVendorState = {
  status: "APPROVED",
  verificationStatus: "NOT_SUBMITTED",
  verificationSubmittedAt: null,
};

const cardFront: VerificationDocumentLike = {
  id: "doc_card",
  type: "NATIONAL_ID_FRONT",
  contentType: "application/pdf",
  byteSize: 400_000,
  status: "PENDING",
  reviewNote: null,
  createdAt: new Date("2026-12-08T09:00:00.000Z"),
};

const licence: VerificationDocumentLike = {
  id: "doc_licence",
  type: "BUSINESS_LICENCE",
  contentType: "image/jpeg",
  byteSize: 500_000,
  status: "PENDING",
  reviewNote: null,
  createdAt: new Date("2026-12-08T09:05:00.000Z"),
};

const SLOT_LABELS: Record<VerificationStepId, string[]> = {
  nida: ["studio.onboarding.slots.nidaFront.label", "studio.onboarding.slots.nidaBack.label"],
  licence: ["studio.onboarding.slots.businessLicence.label"],
  selfie: ["studio.onboarding.slots.selfie.label"],
};

function renderStep(step: VerificationStepId, documents: VerificationDocumentLike[] = []) {
  render(
    <VerificationCaptureStep step={step} intro="intro" documents={documents} vendor={vendor} />,
  );
}

beforeEach(() => {
  handoffAction.mockReset();
  submitAction.mockReset();
  router.push.mockReset();
  router.refresh.mockReset();
});

describe("a capture page", () => {
  it.each(VERIFICATION_STEPS.map((step) => step.id) as VerificationStepId[])(
    "shows only its own captures on %s",
    (step) => {
      // Every document on file, so no page has a reason to hide a slot it does not own.
      renderStep(step, [cardFront, licence, { ...licence, id: "d3", type: "SELFIE" }]);

      for (const [other, labels] of Object.entries(SLOT_LABELS)) {
        for (const label of labels) {
          if (other === step) {
            expect(screen.getByText(label)).toBeInTheDocument();
          } else {
            expect(screen.queryByText(label)).toBeNull();
          }
        }
      }
    },
  );

  it("holds Continue until the page's own capture exists", () => {
    renderStep("nida");

    const continueLabel = "studio.onboarding.continue";
    expect(screen.getByRole("button", { name: continueLabel })).toBeDisabled();
    expect(screen.queryByRole("link", { name: continueLabel })).toBeNull();
  });

  it("moves to the next address once the card is on file", () => {
    // A two-page PDF answers the whole card, so one row is enough to make the address ahead real.
    renderStep("nida", [cardFront]);

    expect(screen.getByRole("link", { name: "studio.onboarding.continue" })).toHaveAttribute(
      "href",
      "/vendor/onboarding/verification/licence",
    );
    expect(screen.getByRole("link", { name: /studio.onboarding.back/ })).toHaveAttribute(
      "href",
      "/vendor/onboarding/shop",
    );
  });

  it("sends the last capture to the summary instead of another camera", () => {
    renderStep("selfie", [cardFront, licence, { ...licence, id: "d3", type: "SELFIE" }]);

    expect(screen.getByRole("link", { name: "studio.onboarding.reviewCaptures" })).toHaveAttribute(
      "href",
      "/vendor/onboarding/verification/summary",
    );
    expect(screen.getByRole("link", { name: /studio.onboarding.back/ })).toHaveAttribute(
      "href",
      "/vendor/onboarding/verification/licence",
    );
  });
});
