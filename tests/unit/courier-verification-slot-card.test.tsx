// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const refreshSpy = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: refreshSpy }),
}));

import { CourierSlotCard } from "@/components/delivery/courier-verification-slot";
import { COURIER_VERIFICATION_SLOTS } from "@/features/delivery/verification-rules";
import { I18nProvider } from "@/i18n/client";

/**
 * The card is the only bridge between a slot and the wire, and the routes accept nothing but the
 * `DeliveryDocumentType` enum value as `slot`. Documents upload directly on the device in hand; the
 * selfie is the only slot a desktop may send to a phone. These tests drive the real buttons on both
 * surfaces so a regression fails here instead of in front of a courier mid-application.
 */

interface SentUpload {
  url: string;
  form: FormData;
}

class FakeXHR {
  static sent: SentUpload[] = [];
  static failNext = false;
  url = "";
  status = 0;
  responseText = "";
  withCredentials = false;
  upload = { addEventListener: () => undefined };
  private listeners = new Map<string, () => void>();

  open(_method: string, url: string) {
    this.url = url;
  }

  addEventListener(type: string, listener: () => void) {
    this.listeners.set(type, listener);
  }

  send(form: FormData) {
    FakeXHR.sent.push({ url: this.url, form });
    this.status = FakeXHR.failNext ? 400 : 200;
    this.responseText = FakeXHR.failNext
      ? JSON.stringify({ ok: false, reason: "unknown_slot" })
      : JSON.stringify({
          ok: true,
          document: { id: "doc-1", previewUrl: "/api/delivery/documents/doc-1" },
        });
    setTimeout(() => this.listeners.get("load")?.(), 0);
  }
}

function jsonResponse(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

function fetchHandler() {
  return vi.fn(async (input: string, init?: { method?: string; body?: string }) => {
    if (input.startsWith("/api/courier/onboarding/verification/handoff")) {
      return jsonResponse({
        ok: true,
        token: "T".repeat(43),
        slot: "SELFIE",
        captureUrl: `http://localhost:3000/courier/register/verification/handoff?handoff=${"T".repeat(43)}`,
        expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
        qr: { viewBox: "0 0 21 21", darkPath: "M0 0h1v1z" },
      });
    }
    if (input.startsWith("/api/courier/onboarding/verification/status")) {
      return jsonResponse({
        ok: true,
        redeemed: false,
        started: false,
        cancelled: false,
        expired: false,
        frozen: false,
        captured: null,
      });
    }
    if (init?.method === "DELETE") return jsonResponse({ ok: true });
    return jsonResponse({ ok: false, reason: "unreachable" }, 500);
  });
}

function renderCard(slot: (typeof COURIER_VERIFICATION_SLOTS)[number]) {
  return render(
    <I18nProvider>
      <CourierSlotCard
        slot={slot.type}
        label={slot.type}
        hint="Photograph it whole."
        cameraOnly={slot.cameraOnly}
        acceptsPdf={slot.acceptsPdf}
        required
        frozen={false}
        allowHandoff={slot.handoff}
        document={null}
      />
    </I18nProvider>,
  );
}

function stubDesktop() {
  window.matchMedia = ((media: string) => ({
    matches: false,
    media,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

function stubPhone() {
  window.matchMedia = ((media: string) => ({
    matches: media === "(pointer: coarse)",
    media,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia: vi.fn() },
  });
  Object.defineProperty(window, "isSecureContext", { configurable: true, value: true });
}

let fetchMock: ReturnType<typeof fetchHandler>;

beforeEach(() => {
  FakeXHR.sent = [];
  FakeXHR.failNext = false;
  fetchMock = fetchHandler();
  vi.stubGlobal("XMLHttpRequest", FakeXHR);
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("CourierSlotCard on a desktop", () => {
  beforeEach(stubDesktop);

  it.each(
    COURIER_VERIFICATION_SLOTS.filter((slot) => !slot.handoff).map((slot) => [slot.type, slot]),
  )("%s uploads directly and shows no phone handoff", async (_type, slot) => {
    const { container } = renderCard(slot);

    expect(screen.queryByRole("button", { name: "Continue on phone" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Upload from this computer" }));
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input).toBeTruthy();
    if (slot.acceptsPdf) expect(input.accept).toContain("application/pdf");
    else expect(input.accept).not.toContain("application/pdf");

    fireEvent.change(input, {
      target: { files: [new File([new Uint8Array([1])], "scan.jpg", { type: "image/jpeg" })] },
    });

    await waitFor(() => expect(FakeXHR.sent).toHaveLength(1));
    const { url, form } = FakeXHR.sent[0]!;
    expect(url).toBe("/api/courier/onboarding/verification/documents");
    expect(form.get("slot")).toBe(slot.type);
    expect(form.get("captureMethod")).toBe("FILE_UPLOAD");
    expect(form.get("captureSurface")).toBe("DESKTOP");
    await waitFor(() => expect(refreshSpy).toHaveBeenCalled());
  });

  it("offers the selfie the QR handoff and no file picker", async () => {
    const selfie = COURIER_VERIFICATION_SLOTS.find((slot) => slot.type === "SELFIE")!;
    renderCard(selfie);

    expect(screen.queryByRole("button", { name: "Upload from this computer" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Continue on phone" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const call = fetchMock.mock.calls.find(
      ([url, init]) =>
        String(url).startsWith("/api/courier/onboarding/verification/handoff") &&
        init?.method === "POST",
    );
    expect(call).toBeTruthy();
    const body = JSON.parse(String(call![1]?.body)) as { slot: string; surface: string };
    expect(body.slot).toBe("SELFIE");
    expect(body.surface).toBe("DESKTOP");
  });

  it("surfaces the server refusal instead of inventing success", async () => {
    FakeXHR.failNext = true;
    const { container } = renderCard(COURIER_VERIFICATION_SLOTS[0]!);

    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, {
      target: { files: [new File([new Uint8Array([1])], "scan.jpg", { type: "image/jpeg" })] },
    });

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe("Unknown document type."),
    );
    expect(refreshSpy).not.toHaveBeenCalled();
  });
});

describe("CourierSlotCard on a phone", () => {
  beforeEach(stubPhone);

  it.each(
    COURIER_VERIFICATION_SLOTS.filter((slot) => !slot.cameraOnly).map((slot) => [slot.type, slot]),
  )("%s uploads through the native picker with no QR action", async (_type, slot) => {
    const { container } = renderCard(slot);

    expect(screen.queryByRole("button", { name: "Continue on phone" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Upload file" }));
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, {
      target: { files: [new File([new Uint8Array([1])], "scan.jpg", { type: "image/jpeg" })] },
    });

    await waitFor(() => expect(FakeXHR.sent).toHaveLength(1));
    const { form } = FakeXHR.sent[0]!;
    expect(form.get("slot")).toBe(slot.type);
    expect(form.get("captureSurface")).toBe("MOBILE_DIRECT");
  });

  it("takes the live selfie straight from the front camera, never a QR", () => {
    const selfie = COURIER_VERIFICATION_SLOTS.find((slot) => slot.type === "SELFIE")!;
    renderCard(selfie);

    expect(screen.queryByRole("button", { name: "Continue on phone" })).toBeNull();
    expect(screen.getByRole("button", { name: "Take live selfie" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Upload file" })).toBeNull();
  });
});
