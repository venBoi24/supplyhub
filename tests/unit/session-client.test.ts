// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  clientDeadline,
  fetchSessionStatus,
  isSessionTiming,
  isSigningOut,
  postSessionActivity,
  publishSessionBroadcast,
  requestSignOut,
  secondsUntilDeadline,
  SESSION_ACTIVITY_ENDPOINT,
  SESSION_CHANNEL_NAME,
  SESSION_STATUS_ENDPOINT,
  shouldPostActivity,
  subscribeSessionBroadcast,
  type SessionTiming,
} from "@/features/auth/session-client";

function timing(overrides: Partial<SessionTiming> = {}): SessionTiming {
  return {
    idleExpiresAt: "2026-12-17T10:05:00.000Z",
    hardExpiresAt: "2026-12-17T10:05:30.000Z",
    serverNow: "2026-12-17T10:00:00.000Z",
    warningMs: 300_000,
    graceMs: 30_000,
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200, type = "basic"): Response {
  return {
    type,
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  delete document.documentElement.dataset.signingOut;
  vi.unstubAllGlobals();
});

describe("session timing helpers", () => {
  it("validates the timing shape strictly", () => {
    expect(isSessionTiming(timing())).toBe(true);
    expect(isSessionTiming({ ...timing(), idleExpiresAt: "nope" })).toBe(false);
    expect(isSessionTiming({ ...timing(), warningMs: Number.NaN })).toBe(false);
    expect(isSessionTiming({ ...timing(), graceMs: "30000" })).toBe(false);
    expect(isSessionTiming(null)).toBe(false);
  });

  it("converts server deadlines to local deadlines using the server clock, not this browser's", () => {
    // The browser clock is years off; only the distances reported by the server matter.
    const receivedAt = Date.UTC(2001, 0, 1, 0, 0, 0);
    const deadlines = clientDeadline(timing(), receivedAt);
    expect(deadlines.warningAtMs).toBe(receivedAt + 5 * 60 * 1000);
    expect(deadlines.hardAtMs).toBe(receivedAt + 5 * 60 * 1000 + 30 * 1000);
  });

  it("rounds the remaining time up and never goes negative", () => {
    expect(secondsUntilDeadline(10_001, 10_000)).toBe(1);
    expect(secondsUntilDeadline(13_200, 10_000)).toBe(4);
    expect(secondsUntilDeadline(9_000, 10_000)).toBe(0);
  });

  it("only posts activity for a trusted interaction on an active authenticated session within throttle", () => {
    const base = {
      authenticated: true,
      warningOpen: false,
      trusted: true,
      lastSentAtMs: null,
      nowMs: 100_000,
    };
    expect(shouldPostActivity(base)).toBe(true);
    expect(shouldPostActivity({ ...base, authenticated: false })).toBe(false);
    expect(shouldPostActivity({ ...base, warningOpen: true })).toBe(false);
    expect(shouldPostActivity({ ...base, trusted: false })).toBe(false);
    expect(shouldPostActivity({ ...base, lastSentAtMs: 95_000 })).toBe(false);
    expect(shouldPostActivity({ ...base, lastSentAtMs: 90_000 })).toBe(true);
    expect(shouldPostActivity({ ...base, lastSentAtMs: 80_000, throttleMs: 5_000 })).toBe(true);
  });
});

describe("fetchSessionStatus", () => {
  it("reads active and warning status with no-store credentials", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ authenticated: true, phase: "warning", timing: timing() }),
    );

    const result = await fetchSessionStatus();

    expect(result).toEqual({ authenticated: true, phase: "warning", timing: timing() });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(SESSION_STATUS_ENDPOINT);
    expect(init.method).toBe("GET");
    expect(init.cache).toBe("no-store");
    expect(init.credentials).toBe("same-origin");
  });

  it("normalises an unrecognised phase to active", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ authenticated: true, phase: "weird", timing: timing() }),
    );
    await expect(fetchSessionStatus()).resolves.toMatchObject({ phase: "active" });
  });

  it("reports unauthenticated and pending states", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ authenticated: false, pending: true }));
    await expect(fetchSessionStatus()).resolves.toEqual({ authenticated: false, pending: true });

    fetchMock.mockResolvedValueOnce(jsonResponse({ authenticated: false }));
    await expect(fetchSessionStatus()).resolves.toEqual({ authenticated: false, pending: false });
  });

  it("treats HTTP errors, malformed bodies and network failures as unavailable", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({}, 503));
    await expect(fetchSessionStatus()).resolves.toEqual({ unavailable: true });

    fetchMock.mockResolvedValueOnce(jsonResponse({ authenticated: true, timing: {} }));
    await expect(fetchSessionStatus()).resolves.toEqual({ unavailable: true });

    fetchMock.mockRejectedValueOnce(new Error("offline"));
    await expect(fetchSessionStatus()).resolves.toEqual({ unavailable: true });
  });
});

describe("postSessionActivity", () => {
  it("posts a keepalive activity event and validates fresh timing", async () => {
    const fresh = timing({ idleExpiresAt: "2026-12-17T10:10:00.000Z" });
    fetchMock.mockResolvedValue(jsonResponse({ ok: true, timing: fresh }));

    const result = await postSessionActivity();

    expect(result).toEqual({ ok: true, timing: fresh });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(SESSION_ACTIVITY_ENDPOINT);
    expect(init.method).toBe("POST");
    expect(init.keepalive).toBe(true);
    expect(init.cache).toBe("no-store");
    expect(init.credentials).toBe("same-origin");
    expect(init.body).toBe(JSON.stringify({ event: "activity" }));
  });

  it("reports a 401 as unauthenticated", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ ok: false, reason: "unauthenticated" }, 401));
    await expect(postSessionActivity()).resolves.toEqual({
      ok: false,
      unauthenticated: true,
      unavailable: false,
    });
  });

  it("reports a 401-like body on 200 as unauthenticated", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ ok: false, reason: "unauthenticated", authenticated: false }),
    );
    await expect(postSessionActivity()).resolves.toEqual({
      ok: false,
      unauthenticated: true,
      unavailable: false,
    });
  });

  it("reports a revoked/expired refusal reason as unauthenticated", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ ok: false, reason: "idle_timeout" }, 401));
    await expect(postSessionActivity()).resolves.toEqual({
      ok: false,
      unauthenticated: true,
      unavailable: false,
    });
  });

  it("reports server errors, malformed answers and network failures as unavailable", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({}, 503));
    await expect(postSessionActivity()).resolves.toEqual({
      ok: false,
      unauthenticated: false,
      unavailable: true,
    });

    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true }));
    await expect(postSessionActivity()).resolves.toEqual({
      ok: false,
      unauthenticated: false,
      unavailable: true,
    });

    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: false, reason: "invalid_request" }, 400));
    await expect(postSessionActivity()).resolves.toEqual({
      ok: false,
      unauthenticated: false,
      unavailable: false,
    });

    fetchMock.mockRejectedValueOnce(new Error("offline"));
    await expect(postSessionActivity()).resolves.toEqual({
      ok: false,
      unauthenticated: false,
      unavailable: true,
    });
  });
});

describe("requestSignOut", () => {
  it("accepts only a JSON answer that proves revocation and a safe destination", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ ok: true, redirectTo: "/sign-in?next=%2Faccount" }));

    await expect(requestSignOut({ next: "/account", everywhere: true })).resolves.toEqual({
      ok: true,
      redirectTo: "/sign-in?next=%2Faccount",
    });

    expect(isSigningOut()).toBe(true);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/auth/sign-out");
    expect(init.method).toBe("POST");
    expect(init.redirect).toBe("manual");
    expect(init.cache).toBe("no-store");
    expect(init.credentials).toBe("same-origin");
    expect(new Headers(init.headers).get("accept")).toBe("application/json");
    expect(String(init.body)).toBe("next=%2Faccount&everywhere=1");
  });

  it.each([
    ["an opaque redirect", { type: "opaqueredirect", ok: false, status: 0 } as Response],
    ["a 403", jsonResponse({ ok: false, reason: "cross_origin" }, 403)],
    ["a 503", jsonResponse({ ok: false, reason: "revocation_failed" }, 503)],
    ["a 200 refusal", jsonResponse({ ok: false, reason: "not_revoked" })],
    ["a protocol-relative destination", jsonResponse({ ok: true, redirectTo: "//evil.example" })],
    ["an absolute destination", jsonResponse({ ok: true, redirectTo: "https://evil.example" })],
    ["a backslash destination", jsonResponse({ ok: true, redirectTo: "/\\evil" })],
    ["a missing destination", jsonResponse({ ok: true })],
  ])("treats %s as failure, never success", async (_label, response) => {
    fetchMock.mockResolvedValue(response);
    const outcome = await requestSignOut();
    expect(outcome.ok).toBe(false);
  });

  it("clears the sign-out marker on every failure so the guard keeps working", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: false, reason: "revocation_failed" }, 503));
    await requestSignOut();
    expect(isSigningOut()).toBe(false);

    fetchMock.mockRejectedValueOnce(new Error("offline"));
    await requestSignOut();
    expect(isSigningOut()).toBe(false);
  });

  it("reports a network failure and malformed JSON as failure", async () => {
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    await expect(requestSignOut()).resolves.toEqual({ ok: false, reason: "network" });

    fetchMock.mockResolvedValueOnce({
      type: "basic",
      ok: true,
      status: 200,
      json: async () => {
        throw new Error("not json");
      },
    } as unknown as Response);
    await expect(requestSignOut()).resolves.toEqual({ ok: false, reason: "network" });

    fetchMock.mockResolvedValueOnce(jsonResponse(null));
    await expect(requestSignOut()).resolves.toEqual({ ok: false, reason: "invalid_response" });
  });
});

describe("auth BroadcastChannel sync", () => {
  class FakeBroadcastChannel {
    static instances: FakeBroadcastChannel[] = [];
    name: string;
    onmessage: ((event: { data: unknown }) => void) | null = null;
    constructor(name: string) {
      this.name = name;
      FakeBroadcastChannel.instances.push(this);
    }
    postMessage(data: unknown) {
      for (const channel of FakeBroadcastChannel.instances) {
        if (channel !== this && channel.name === this.name) {
          channel.onmessage?.({ data });
        }
      }
    }
    close() {}
  }

  beforeEach(() => {
    FakeBroadcastChannel.instances = [];
    vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
  });

  it("delivers renewed and signed-out messages from another tab", () => {
    const handler = vi.fn();
    const stop = subscribeSessionBroadcast(handler);
    const subscriber = FakeBroadcastChannel.instances[0];
    if (!subscriber) throw new Error("expected a subscriber channel");

    subscriber.onmessage?.({
      data: { type: "renewed", timing: timing(), senderId: "other-tab" },
    });
    subscriber.onmessage?.({ data: { type: "signed-out", senderId: "other-tab" } });
    subscriber.onmessage?.({ data: { type: "renewed", timing: {}, senderId: "other-tab" } });

    expect(handler).toHaveBeenCalledTimes(2);
    expect(handler).toHaveBeenNthCalledWith(1, {
      type: "renewed",
      timing: timing(),
      senderId: "other-tab",
    });
    expect(handler).toHaveBeenNthCalledWith(2, {
      type: "signed-out",
      senderId: "other-tab",
    });

    stop();
    subscriber.onmessage?.({
      data: { type: "renewed", timing: timing(), senderId: "other-tab" },
    });
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it("ignores messages published by this same tab", () => {
    const handler = vi.fn();
    const stop = subscribeSessionBroadcast(handler);

    publishSessionBroadcast({ type: "signed-out" });

    expect(handler).not.toHaveBeenCalled();
    stop();
  });

  it("uses the documented channel name", () => {
    const stop = subscribeSessionBroadcast(() => {});
    expect(FakeBroadcastChannel.instances[0]?.name).toBe(SESSION_CHANNEL_NAME);
    stop();
  });
});
