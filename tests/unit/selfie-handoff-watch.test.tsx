// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { handoffAction, submitAction, router, replies, fetchCalls } = vi.hoisted(() => ({
  handoffAction: vi.fn(),
  submitAction: vi.fn(),
  router: { push: vi.fn(), refresh: vi.fn() },
  replies: [] as unknown[],
  fetchCalls: [] as string[],
}));

vi.mock("@/features/vendors/onboarding-actions", () => ({
  createVerificationHandoffAction: handoffAction,
  submitSellerVerificationAction: submitAction,
}));
// Keys instead of copy, so the assertions describe which message the panel chose.
vi.mock("@/i18n/client", () => ({
  useT: () => (key: string) => key,
  useI18n: () => ({ formatDate: (value: unknown) => String(value) }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { SellerVerificationForm } from "@/components/vendor/seller-verification-form";
import { DeliveryDocumentStatus, DeliveryDocumentType } from "@/generated/prisma/enums";
import type {
  VerificationDocumentLike,
  VerificationVendorState,
} from "@/features/vendors/verification";

const card: VerificationDocumentLike = {
  id: "doc_card",
  type: DeliveryDocumentType.NATIONAL_ID_FRONT,
  contentType: "application/pdf",
  byteSize: 400_000,
  status: DeliveryDocumentStatus.PENDING,
  reviewNote: null,
  createdAt: new Date("2026-12-08T09:00:00.000Z"),
};

const licence: VerificationDocumentLike = {
  id: "doc_licence",
  type: DeliveryDocumentType.BUSINESS_LICENCE,
  contentType: "image/jpeg",
  byteSize: 500_000,
  status: DeliveryDocumentStatus.PENDING,
  reviewNote: null,
  createdAt: new Date("2026-12-08T09:05:00.000Z"),
};

const vendor: VerificationVendorState = {
  status: "APPROVED",
  verificationStatus: "NOT_SUBMITTED",
  verificationSubmittedAt: null,
};

const noSelfie = { ok: true, selfie: null, phoneOpened: false, frozen: false };
const withSelfie = {
  ok: true,
  selfie: {
    id: "doc_selfie",
    type: "SELFIE",
    contentType: "image/jpeg",
    byteSize: 220_000,
    createdAt: "2026-12-08T09:20:00.000Z",
  },
  phoneOpened: true,
  frozen: false,
};

/** A desktop: a fine pointer, a secure address, and no camera the seller is asked to trust. */
function pretendDesktop() {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
  Object.defineProperty(window, "isSecureContext", { configurable: true, value: true });
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: undefined });
}

/** Walks the wizard to the selfie panel and asks for the handoff code, which starts the watch. */
async function openHandoffPanel() {
  render(<SellerVerificationForm intro="intro" documents={[card, licence]} vendor={vendor} />);

  for (let step = 0; step < 2; step += 1) {
    fireEvent.click(screen.getByRole("button", { name: "studio.onboarding.continue" }));
  }

  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "studio.onboarding.handoff.show" }));
  });
  await act(async () => {
    await Promise.resolve();
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  pretendDesktop();
  replies.length = 0;
  fetchCalls.length = 0;
  handoffAction.mockResolvedValue({
    ok: true,
    href: "http://127.0.0.1:3000/vendor/onboarding/verification?handoff=token",
    viewBox: "0 0 21 21",
    darkPath: "M0 0h1v1H0z",
    expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
  });
  submitAction.mockResolvedValue({ status: "idle" });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      fetchCalls.push(String(input));
      const body = replies.shift() ?? noSelfie;
      return {
        ok: true,
        status: 200,
        json: async () => body,
      } as Response;
    }),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the desktop waiting for the phone's selfie", () => {
  it("asks the server straight away and keeps asking on a backing-off cadence", async () => {
    replies.push(noSelfie, noSelfie, noSelfie);
    await openHandoffPanel();

    // Enabling the watch fires the first look; the QR panel is what made it worth waiting for.
    expect(fetchCalls).toEqual(["/api/vendor/onboarding/verification/status"]);
    expect(screen.getByText(/studio.onboarding.handoff.watchWaiting/)).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_500);
    });
    expect(fetchCalls).toHaveLength(2);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_500);
    });
    expect(fetchCalls).toHaveLength(3);
  });

  it("takes the photo in, says so, and stops polling — without the seller reloading", async () => {
    replies.push(noSelfie, withSelfie);
    await openHandoffPanel();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_500);
    });

    expect(router.refresh).toHaveBeenCalledTimes(1);
    // The waiting panel is gone, replaced by the capture and the words that describe it.
    expect(screen.queryByText(/studio.onboarding.handoff.watchWaiting/)).toBeNull();
    expect(screen.getByText("studio.onboarding.handoff.justReceived")).toBeInTheDocument();
    expect(
      screen.getByRole("img", { name: "studio.onboarding.slots.selfie.label" }),
    ).toHaveAttribute("src", "/api/vendor/documents/doc_selfie");

    const pollsSoFar = fetchCalls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(fetchCalls, "a finished wait must not keep asking").toHaveLength(pollsSoFar);
  });

  it("keeps the seller on the step they were on and simply hands over the result", async () => {
    replies.push(withSelfie);
    await openHandoffPanel();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    // The selfie step stays current: the waiting panel inside it is what changes, not the wizard.
    expect(screen.getByText("studio.onboarding.steps.selfie")).toBeInTheDocument();
    expect(screen.queryByText("studio.onboarding.summaryTitle")).toBeNull();
    // And the step counter now counts the capture, which is what enables Review captures.
    expect(screen.getByRole("button", { name: "studio.onboarding.reviewCaptures" })).toBeEnabled();
  });

  it("goes quiet on a dead network, then finds the photo when the connection returns", async () => {
    replies.push(noSelfie);
    await openHandoffPanel();

    // A request that never lands: the fetch stub throws from here on.
    fetchMockFailure(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_500);
    });
    expect(screen.getByText(/studio.onboarding.handoff.watchSlow/)).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    // 5s → 10s → 20s: still trying, no longer knocking every few seconds.
    expect(fetchCalls).toHaveLength(4);

    fetchMockFailure(false);
    replies.push(withSelfie);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });

    expect(screen.getByText("studio.onboarding.handoff.justReceived")).toBeInTheDocument();
  });

  it("does not start a watch on a phone that can take the photo itself", async () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: vi.fn(() => ({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: vi.fn() },
    });

    render(<SellerVerificationForm intro="intro" documents={[card, licence]} vendor={vendor} />);
    for (let step = 0; step < 2; step += 1) {
      fireEvent.click(screen.getByRole("button", { name: "studio.onboarding.continue" }));
    }

    expect(screen.getByRole("button", { name: "studio.onboarding.takePhoto" })).toBeInTheDocument();
    expect(fetchCalls).toHaveLength(0);
  });
});

function fetchMockFailure(fail: boolean) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      // An attempt counts whether or not it came back — that is what the back-off is measuring.
      fetchCalls.push(String(input));
      if (fail) throw new TypeError("Failed to fetch");
      const body = replies.shift() ?? noSelfie;
      return { ok: true, status: 200, json: async () => body } as Response;
    }),
  );
}
