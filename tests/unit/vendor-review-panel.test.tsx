// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

/**
 * What the decision panel says about a pack that has already been decided, capture by capture.
 *
 * The panel used to be handed only the undecided rows, so an administrator who had ticked every
 * photograph "Approve" was left looking at "No documents uploaded yet." beside an Approve button the
 * server refused. The panel no longer decides anything on its own — the pages hand it the output of
 * `evaluateApprovalReadiness` — so these tests pin the two things it is responsible for: listing the
 * live captures with the decision already made on each, and saying out loud when the shop cannot be
 * opened yet.
 */

vi.mock("@/features/vendors/actions", () => ({
  reviewVendorApplicationAction: async () => ({ status: "idle" }),
  requestVendorResubmissionAction: async () => ({ status: "idle" }),
}));

// The locale provider switches the router when the seller changes language, and jsdom has no
// mounted router to switch.
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/admin/vendors",
}));

import { VendorReviewActions } from "@/components/vendors/vendor-review-actions";
import { I18nProvider } from "@/i18n/client";
import { evaluateApprovalReadiness } from "@/features/vendors/verification";

const APPROVED_PACK = [
  { id: "doc-front", type: "NATIONAL_ID_FRONT", status: "APPROVED" },
  { id: "doc-back", type: "NATIONAL_ID_BACK", status: "APPROVED" },
  { id: "doc-licence", type: "BUSINESS_LICENCE", status: "APPROVED" },
  { id: "doc-selfie", type: "SELFIE", status: "APPROVED" },
];

/** A row's status is its own text node, prefixed by the separator the panel draws. */
const decided = (label: string) => `· ${label}`;

function renderPanel(props: React.ComponentProps<typeof VendorReviewActions>) {
  return render(
    <I18nProvider>
      <VendorReviewActions {...props} />
    </I18nProvider>,
  );
}

/** The panel fed by the same rule the approve action runs, which is how the pages use it. */
function renderReadiness(documents: typeof APPROVED_PACK) {
  const review = evaluateApprovalReadiness(
    documents.map((document) => ({
      ...document,
      contentType: document.id === "doc-licence" ? "application/pdf" : "image/jpeg",
      createdAt: new Date("2026-12-08T07:00:00.000Z"),
    })) as Parameters<typeof evaluateApprovalReadiness>[0],
  );

  return renderPanel({
    vendorId: "vendor-1",
    documents: review.onFile,
    approvalBlocked: review.canApprove ? null : review.reason,
  });
}

describe("vendor review decision panel", () => {
  it("lists a fully approved pack by name, with each decision shown", () => {
    renderReadiness(APPROVED_PACK);

    expect(screen.getByText("NIDA card front")).toBeInTheDocument();
    expect(screen.getByText("Face photo")).toBeInTheDocument();
    expect(screen.getAllByText(decided("Approved"))).toHaveLength(4);
    expect(screen.queryByText("No documents uploaded yet.")).not.toBeInTheDocument();
  });

  it("offers the shop approval for a decided pack instead of refusing it", () => {
    renderReadiness(APPROVED_PACK);

    expect(screen.getByRole("button", { name: "Approve studio" })).toBeEnabled();
    expect(screen.queryByText(/the studio cannot be approved yet/)).not.toBeInTheDocument();
    expect(
      screen.queryByText("This seller has not submitted verification documents yet."),
    ).not.toBeInTheDocument();
  });

  it("names the missing capture when the set is incomplete", () => {
    renderReadiness(APPROVED_PACK.filter((document) => document.type !== "SELFIE"));

    expect(
      screen.getByText(
        "This application is missing required captures, so the studio cannot be approved yet. Ask for new copies or reject it.",
      ),
    ).toBeInTheDocument();
    // The three captures that are on file are still listed, so the reason to send for a fourth is visible.
    expect(screen.getAllByText(decided("Approved"))).toHaveLength(3);
  });

  it("says a capture was refused rather than absent when one came back", () => {
    renderReadiness(
      APPROVED_PACK.map((document) =>
        document.type === "SELFIE" ? { ...document, status: "REJECTED" } : document,
      ),
    );

    expect(
      screen.getByText(
        "Some required captures were rejected, sent back or expired, so the studio cannot be approved yet. Ask for new copies or reject the application.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(decided("Rejected"))).toBeInTheDocument();
  });

  it("keeps an empty application saying so, with nothing to tick and nothing to send back", () => {
    renderPanel({ vendorId: "vendor-1", documents: [], approvalBlocked: "no_documents" });

    expect(
      screen.getByText("This seller has not submitted verification documents yet."),
    ).toBeInTheDocument();
    expect(screen.getByText("No documents uploaded yet.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Request resubmission" })).toBeDisabled();
  });
});
