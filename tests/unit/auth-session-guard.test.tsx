// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any -- controllable session doubles; nothing real is contacted. */

import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SessionBroadcastMessage, SessionTiming } from "@/features/auth/session-client";

const state = vi.hoisted(() => ({
  pathname: "/account",
  fetchStatus: vi.fn(),
  postActivity: vi.fn(),
  requestSignOut: vi.fn(),
  publish: vi.fn(),
  handler: null as ((message: SessionBroadcastMessage) => void) | null,
  unsubscribe: vi.fn(),
  navigate: vi.fn(),
  reload: vi.fn(),
}));

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }));

vi.mock("next/navigation", () => ({
  usePathname: () => state.pathname,
  useRouter: () => router,
}));
vi.mock("@/components/auth/navigate-document", () => ({
  navigateDocument: state.navigate,
  reloadDocument: state.reload,
}));
vi.mock("@/features/auth/session-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/auth/session-client")>();
  return {
    ...actual,
    fetchSessionStatus: state.fetchStatus,
    postSessionActivity: state.postActivity,
    requestSignOut: state.requestSignOut,
    publishSessionBroadcast: state.publish,
    subscribeSessionBroadcast: (handler: (message: SessionBroadcastMessage) => void) => {
      state.handler = handler;
      return state.unsubscribe;
    },
  };
});

import { AuthSessionGuard, expiredRedirectPath } from "@/components/auth/auth-session-guard";
import { I18nProvider } from "@/i18n/client";

const NOW = Date.UTC(2026, 11, 17, 12, 0, 0);
const IDLE_MS = 5 * 60 * 1000;
const GRACE_MS = 30 * 1000;

function timingIdleIn(idleInMs: number): SessionTiming {
  const now = Date.now();
  return {
    idleExpiresAt: new Date(now + idleInMs).toISOString(),
    hardExpiresAt: new Date(now + idleInMs + GRACE_MS).toISOString(),
    serverNow: new Date(now).toISOString(),
    warningMs: IDLE_MS,
    graceMs: GRACE_MS,
  };
}

function activeStatus(idleInMs = IDLE_MS) {
  return { authenticated: true, phase: "active", timing: timingIdleIn(idleInMs) } as const;
}

function renderGuard() {
  return render(
    <I18nProvider>
      <AuthSessionGuard />
    </I18nProvider>,
  );
}

async function flush() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function trustedEvent(type: string): Event {
  const listener = capturedListeners.get(type);
  expect(listener, `a capture listener for ${type}`).toBeDefined();
  return { isTrusted: true, type } as unknown as Event;
}

async function dispatchTrusted(type: string) {
  const listener = capturedListeners.get(type);
  expect(listener, `a capture listener for ${type}`).toBeDefined();
  await act(async () => {
    (listener as unknown as (event: Event) => void)(trustedEvent(type));
  });
  await flush();
}

const capturedListeners = new Map<string, EventListenerOrEventListenerObject>();
let originalAddEventListener: (...args: any[]) => any;
const TRUSTED_TYPES = new Set(["pointerdown", "keydown", "touchstart", "wheel"]);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  capturedListeners.clear();
  originalAddEventListener = window.addEventListener.bind(window);
  (vi.spyOn(window, "addEventListener") as any).mockImplementation(
    (type: string, listener: any, options?: any) => {
      if (TRUSTED_TYPES.has(type)) capturedListeners.set(type, listener);
      originalAddEventListener(type, listener, options);
    },
  );
  state.pathname = "/account";
  state.fetchStatus.mockReset();
  state.postActivity.mockReset();
  state.requestSignOut.mockReset();
  state.publish.mockReset();
  state.unsubscribe.mockReset();
  state.navigate.mockReset();
  state.reload.mockReset();
  state.handler = null;

  state.fetchStatus.mockImplementation(async () => activeStatus(IDLE_MS));
  state.postActivity.mockImplementation(async () => ({ ok: true, timing: timingIdleIn(IDLE_MS) }));
  state.requestSignOut.mockResolvedValue({
    ok: true,
    redirectTo: "/sign-in?expired=1&next=%2Faccount",
  });
});

afterEach(() => {
  delete document.documentElement.dataset.signingOut;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("expiredRedirectPath", () => {
  it("carries the current protected path so sign-in returns the visitor to it", () => {
    expect(expiredRedirectPath("/account")).toBe("/sign-in?expired=1&next=%2Faccount");
    expect(expiredRedirectPath("/vendor/orders")).toBe(
      "/sign-in?expired=1&next=%2Fvendor%2Forders",
    );
  });

  it("does not loop back to sign-in or verification pages", () => {
    expect(expiredRedirectPath("/")).toBe("/sign-in?expired=1");
    expect(expiredRedirectPath("/sign-in")).toBe("/sign-in?expired=1");
    expect(expiredRedirectPath("/sign-in?next=%2Faccount")).toBe("/sign-in?expired=1");
    expect(expiredRedirectPath("/verify-sign-in")).toBe("/sign-in?expired=1");
  });
});

describe("AuthSessionGuard warning and renewal", () => {
  it("opens the warning five minutes after the last activity and counts the 30 second grace", async () => {
    renderGuard();
    await flush();

    expect(screen.queryByRole("alertdialog")).toBeNull();

    await advance(IDLE_MS);

    const dialog = screen.getByRole("alertdialog");
    expect(dialog.textContent).toContain("You have been inactive");
    expect(dialog.textContent).toContain("30 seconds");
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
    expect(state.postActivity).not.toHaveBeenCalled();

    await advance(1_000);
    expect(screen.getByRole("alertdialog").textContent).toContain("29 seconds");
  });

  it("keeps the dialog open on Escape and outside interaction", async () => {
    renderGuard();
    await flush();
    await advance(IDLE_MS);

    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
    fireEvent.pointerDown(document.body);

    expect(screen.getByRole("alertdialog")).toBeTruthy();
  });

  it("continues the session on request, closes the dialog, and broadcasts the renewal", async () => {
    renderGuard();
    await flush();
    // Use up most of the idle window so the warning opens at 5 seconds.
    await advance(IDLE_MS);
    expect(screen.getByRole("alertdialog")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Continue session" }));
    await flush();

    expect(state.postActivity).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(state.publish).toHaveBeenCalledWith({
      type: "renewed",
      timing: expect.objectContaining({ warningMs: IDLE_MS, graceMs: GRACE_MS }),
    });

    // A fresh five minutes starts again from the renewal.
    await advance(IDLE_MS - 1);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await advance(1);
    expect(screen.getByRole("alertdialog")).toBeTruthy();
  });

  it("shows an error and keeps the warning open when renewal cannot be confirmed", async () => {
    state.postActivity.mockResolvedValueOnce({
      ok: false,
      unauthenticated: false,
      unavailable: true,
    });
    renderGuard();
    await flush();
    await advance(IDLE_MS);

    fireEvent.click(screen.getByRole("button", { name: "Continue session" }));
    await flush();

    expect(screen.getByRole("alert").textContent).toBe(
      "We could not confirm your session. Please try again.",
    );
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    const again = screen.getByRole("button", { name: "Continue session" });
    expect(again).toBeEnabled();

    fireEvent.click(again);
    await flush();

    expect(state.postActivity).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("expires immediately when the server refuses the continuation", async () => {
    state.postActivity.mockResolvedValueOnce({
      ok: false,
      unauthenticated: true,
      unavailable: false,
    });
    renderGuard();
    await flush();
    await advance(IDLE_MS);

    fireEvent.click(screen.getByRole("button", { name: "Continue session" }));
    await flush();

    expect(state.requestSignOut).toHaveBeenCalledWith({
      next: "/sign-in?expired=1&next=%2Faccount",
    });
    expect(state.publish).toHaveBeenCalledWith({ type: "signed-out" });
    expect(state.navigate).toHaveBeenCalledWith("/sign-in?expired=1&next=%2Faccount");
    expect(screen.getByRole("alertdialog").textContent).toContain("You have been signed out");
  });

  it("ignores untrusted and synthetic activity, and only posts throttled trusted activity", async () => {
    renderGuard();
    await flush();

    window.dispatchEvent(new Event("pointerdown"));
    await flush();
    expect(state.postActivity).not.toHaveBeenCalled();

    await dispatchTrusted("pointerdown");
    expect(state.postActivity).toHaveBeenCalledTimes(1);
    expect(state.publish).toHaveBeenCalledWith({
      type: "renewed",
      timing: expect.objectContaining({ warningMs: IDLE_MS }),
    });

    await dispatchTrusted("keydown");
    expect(state.postActivity).toHaveBeenCalledTimes(1);

    await advance(10_000);
    await dispatchTrusted("wheel");
    expect(state.postActivity).toHaveBeenCalledTimes(2);
  });

  it("does not post activity for a pointerdown on a sign-out control", async () => {
    renderGuard();
    await flush();

    const form = document.createElement("form");
    form.setAttribute("action", "/api/auth/sign-out");
    const button = document.createElement("button");
    button.type = "submit";
    form.appendChild(button);
    document.body.appendChild(form);

    const listener = capturedListeners.get("pointerdown") as EventListener;
    await act(async () => {
      listener({ isTrusted: true, type: "pointerdown", target: button } as unknown as Event);
      await vi.advanceTimersByTimeAsync(0);
    });
    await flush();

    expect(state.postActivity).not.toHaveBeenCalled();
    form.remove();
  });

  it("ignores a stale activity 401 once sign-out is already in progress", async () => {
    let resolveActivity: ((value: any) => void) | null = null;
    state.postActivity.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveActivity = resolve;
        }),
    );
    renderGuard();
    await flush();

    await dispatchTrusted("pointerdown");
    expect(state.postActivity).toHaveBeenCalledTimes(1);

    document.documentElement.dataset.signingOut = "true";
    await act(async () => {
      resolveActivity?.({ ok: false, unauthenticated: true, unavailable: false });
      await vi.advanceTimersByTimeAsync(0);
    });
    await flush();

    expect(state.requestSignOut).not.toHaveBeenCalled();
    expect(state.navigate).not.toHaveBeenCalled();
  });

  it("does not let interaction events dismiss the warning once it is open", async () => {
    renderGuard();
    await flush();
    await advance(IDLE_MS);

    await dispatchTrusted("keydown");

    expect(state.postActivity).not.toHaveBeenCalled();
    expect(screen.getByRole("alertdialog")).toBeTruthy();
  });

  it("offers an immediate sign-out from the warning", async () => {
    state.requestSignOut.mockResolvedValueOnce({ ok: true, redirectTo: "/" });
    renderGuard();
    await flush();
    await advance(IDLE_MS);

    fireEvent.click(screen.getByRole("button", { name: "Sign out now" }));
    await flush();

    expect(state.requestSignOut).toHaveBeenCalledWith({ next: "/" });
    expect(state.publish).toHaveBeenCalledWith({ type: "signed-out" });
    expect(state.navigate).toHaveBeenCalledWith("/");
  });

  it("reports a failed warning sign-out without navigating or pretending success", async () => {
    state.requestSignOut.mockResolvedValueOnce({ ok: false, reason: "http" });
    renderGuard();
    await flush();
    await advance(IDLE_MS);

    fireEvent.click(screen.getByRole("button", { name: "Sign out now" }));
    await flush();

    expect(state.navigate).not.toHaveBeenCalled();
    expect(state.publish).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe(
      "We could not sign you out. Please try again.",
    );
    expect(screen.getByRole("button", { name: "Sign out now" })).toBeEnabled();
  });
});

describe("AuthSessionGuard hard expiry", () => {
  it("signs out automatically at the end of the 30 second grace period", async () => {
    state.fetchStatus.mockImplementation(async () => activeStatus(1_000));
    renderGuard();
    await flush();

    await advance(1_000);
    expect(screen.getByRole("alertdialog").textContent).toContain("30 seconds");

    await advance(GRACE_MS);
    await flush();

    expect(state.requestSignOut).toHaveBeenCalledWith({
      next: "/sign-in?expired=1&next=%2Faccount",
    });
    expect(state.publish).toHaveBeenCalledWith({ type: "signed-out" });
    expect(state.navigate).toHaveBeenCalledWith("/sign-in?expired=1&next=%2Faccount");
  });

  it("does not include sign-in itself as the return destination from a public page", async () => {
    state.pathname = "/";
    state.fetchStatus.mockImplementation(async () => activeStatus(1_000));
    state.requestSignOut.mockResolvedValueOnce({ ok: true, redirectTo: "/sign-in?expired=1" });
    renderGuard();
    await flush();
    await advance(1_000 + GRACE_MS);
    await flush();

    expect(state.requestSignOut).toHaveBeenCalledWith({ next: "/sign-in?expired=1" });
    expect(state.navigate).toHaveBeenCalledWith("/sign-in?expired=1");
  });

  it("shows the expired state and lets the user retry when revocation failed", async () => {
    state.fetchStatus.mockImplementation(async () => activeStatus(1_000));
    state.requestSignOut
      .mockResolvedValueOnce({ ok: false, reason: "http" })
      .mockResolvedValueOnce({
        ok: true,
        redirectTo: "/sign-in?expired=1&next=%2Faccount",
      });
    renderGuard();
    await flush();
    await advance(1_000 + GRACE_MS);
    await flush();

    expect(screen.getByRole("alertdialog").textContent).toContain("You have been signed out");
    expect(screen.getByRole("alert").textContent).toBe(
      "We could not sign you out. Please try again.",
    );
    expect(state.navigate).not.toHaveBeenCalled();
    expect(state.publish).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Sign out now" }));
    await flush();

    expect(state.requestSignOut).toHaveBeenCalledTimes(2);
    expect(state.navigate).toHaveBeenCalledWith("/sign-in?expired=1&next=%2Faccount");
    expect(state.publish).toHaveBeenCalledWith({ type: "signed-out" });
  });
});

describe("AuthSessionGuard server truth and cross-tab sync", () => {
  it("does not show a warning or error when the session status is unavailable", async () => {
    state.fetchStatus.mockResolvedValue({ unavailable: true });
    renderGuard();
    await flush();

    await advance(IDLE_MS + GRACE_MS + 10_000);
    await flush();

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(state.requestSignOut).not.toHaveBeenCalled();
  });

  it("does not treat a pending social sign-in as an active marketplace session", async () => {
    state.fetchStatus.mockResolvedValue({ authenticated: false, pending: true });
    renderGuard();
    await flush();

    await advance(IDLE_MS + GRACE_MS + 10_000);
    await flush();

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(state.requestSignOut).not.toHaveBeenCalled();
    expect(state.postActivity).not.toHaveBeenCalled();
  });

  it("signs out and redirects when a visibility check learns the server session ended", async () => {
    renderGuard();
    await flush();
    await advance(60_000);
    state.fetchStatus.mockResolvedValue({ authenticated: false, pending: false });

    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "visible",
    });
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(state.postActivity).not.toHaveBeenCalled();
    expect(state.requestSignOut).toHaveBeenCalledWith({
      next: "/sign-in?expired=1&next=%2Faccount",
    });
    expect(state.navigate).toHaveBeenCalledWith("/sign-in?expired=1&next=%2Faccount");
  });

  it("re-checks status when the route changes and when the browser navigates history", async () => {
    const { rerender } = renderGuard();
    await flush();
    expect(state.fetchStatus).toHaveBeenCalledTimes(1);

    state.pathname = "/account/settings";
    rerender(
      <I18nProvider>
        <AuthSessionGuard />
      </I18nProvider>,
    );
    await flush();
    expect(state.fetchStatus).toHaveBeenCalledTimes(2);

    await act(async () => {
      window.dispatchEvent(new Event("popstate"));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(state.fetchStatus).toHaveBeenCalledTimes(3);
  });

  it("reloads the document when restored from the back/forward cache", async () => {
    renderGuard();
    await flush();

    const restored = new Event("pageshow");
    Object.defineProperty(restored, "persisted", { value: true });
    window.dispatchEvent(restored);
    expect(state.reload).toHaveBeenCalledTimes(1);

    const ordinary = new Event("pageshow");
    Object.defineProperty(ordinary, "persisted", { value: false });
    window.dispatchEvent(ordinary);
    expect(state.reload).toHaveBeenCalledTimes(1);
  });

  it("closes the warning when another tab renews the session", async () => {
    renderGuard();
    await flush();
    await advance(IDLE_MS);
    expect(screen.getByRole("alertdialog")).toBeTruthy();

    act(() => {
      state.handler?.({
        type: "renewed",
        timing: timingIdleIn(IDLE_MS),
        senderId: "other-tab",
      });
    });
    await flush();

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(state.publish).not.toHaveBeenCalled();
  });

  it("reloads immediately when another tab signs out", async () => {
    renderGuard();
    await flush();

    act(() => {
      state.handler?.({ type: "signed-out", senderId: "other-tab" });
    });

    expect(state.reload).toHaveBeenCalledTimes(1);
  });
});
