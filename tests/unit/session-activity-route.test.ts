// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- session stubs; nothing real is contacted. */

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  current: null as any,
  currentError: null as any,
  renew: vi.fn(),
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

vi.mock("@/server/auth/session", () => ({
  getCurrentAuthSession: async () => {
    if (state.currentError) throw state.currentError;
    return state.current;
  },
}));
vi.mock("@/server/auth/auth-sessions", () => ({
  renewAuthSession: state.renew,
}));
vi.mock("@/lib/logging/logger", () => ({ logger: state.logger }));

import { POST } from "@/app/api/auth/session/activity/route";

const SELF = "http://localhost:3000";
const NO_STORE = "private, no-store, max-age=0, must-revalidate";

function activeCurrent() {
  return {
    actor: { id: "user_1", role: "CUSTOMER" },
    pending: null,
    sessionId: "session_1",
    userId: "user_1",
    timing: null,
  };
}

function post(body: unknown = { event: "activity" }, headers: Record<string, string> = {}) {
  return new Request(`${SELF}/api/auth/session/activity`, {
    method: "POST",
    headers: {
      host: "localhost:3000",
      origin: SELF,
      "sec-fetch-site": "same-origin",
      "content-type": "application/json",
      accept: "application/json",
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function renewed(nowMs = Date.now()) {
  return {
    ok: true,
    session: {
      id: "session_1",
      userId: "user_1",
      sessionVersionAtIssue: 2,
      createdAt: new Date(nowMs - 1000),
      lastActivityAt: new Date(nowMs),
      idleExpiresAt: new Date(nowMs + 5 * 60 * 1000),
      absoluteExpiresAt: new Date(nowMs + 60 * 60 * 1000),
      revokedAt: null,
      revokedReason: null,
    },
    liveness: { live: true, phase: "active" },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  state.current = activeCurrent();
  state.currentError = null;
  state.renew.mockImplementation(async () => renewed());
});

describe("POST /api/auth/session/activity", () => {
  it("renews the current session's idle deadline and returns fresh timing", async () => {
    const response = await POST(post());

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe(NO_STORE);
    expect(response.headers.get("pragma")).toBe("no-cache");
    const body = await response.json();
    expect(body.ok).toBe(true);
    expect(body.timing.warningMs).toBe(5 * 60 * 1000);
    expect(body.timing.graceMs).toBe(30_000);
    expect(Date.parse(body.timing.idleExpiresAt)).toBeGreaterThan(Date.now() + 4 * 60 * 1000);

    expect(state.renew).toHaveBeenCalledWith({
      sessionId: "session_1",
      userId: "user_1",
      now: expect.any(Date),
    });
  });

  it("accepts an empty body as an activity ping", async () => {
    const response = await POST(post(""));
    expect(response.status).toBe(200);
    expect(state.renew).toHaveBeenCalledTimes(1);
  });

  it("refuses a cross-origin write without touching the session", async () => {
    const response = await POST(
      post(
        { event: "activity" },
        { origin: "https://evil.example", "sec-fetch-site": "cross-site" },
      ),
    );

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ ok: false, reason: "cross_origin" });
    expect(state.renew).not.toHaveBeenCalled();
  });

  it("refuses a hand-made request without browser origin marks", async () => {
    const response = await POST(
      new Request(`${SELF}/api/auth/session/activity`, {
        method: "POST",
        headers: { host: "localhost:3000", "content-type": "application/json" },
        body: JSON.stringify({ event: "activity" }),
      }),
    );

    expect(response.status).toBe(403);
    expect(state.renew).not.toHaveBeenCalled();
  });

  it.each([
    ["malformed JSON", "{ nope"],
    ["wrong event", { event: "continue" }],
    ["unknown fields", { event: "activity", extra: true }],
    ["a non-object", "[]"],
  ])("rejects invalid input (%s) with 400", async (_label, body) => {
    const response = await POST(post(body));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ ok: false, reason: "invalid_request" });
    expect(state.renew).not.toHaveBeenCalled();
  });

  it("rejects an unauthenticated caller without renewing anything", async () => {
    state.current = { actor: null, pending: null, sessionId: null, userId: null, timing: null };

    const response = await POST(post());

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({
      ok: false,
      reason: "unauthenticated",
      authenticated: false,
    });
    expect(state.renew).not.toHaveBeenCalled();
  });

  it("rejects a pending social session that has not verified its code", async () => {
    state.current = {
      actor: null,
      pending: { userId: "user_1", email: "a@example.test", name: "A", provider: "google" },
      sessionId: "pending_1",
      userId: "user_1",
      timing: null,
    };

    const response = await POST(post());

    expect(response.status).toBe(401);
    expect(state.renew).not.toHaveBeenCalled();
  });

  it.each(["idle_timeout", "revoked", "session_version", "absolute_expired"])(
    "rejects a session the server refuses to renew (%s)",
    async (reason) => {
      state.renew.mockResolvedValue({ ok: false, reason });

      const response = await POST(post());

      expect(response.status).toBe(401);
      await expect(response.json()).resolves.toEqual({
        ok: false,
        reason,
        authenticated: false,
      });
    },
  );

  it("answers 503 when the renewal cannot be completed, leaving the deadline untouched", async () => {
    state.renew.mockRejectedValue(new Error("db unavailable"));

    const response = await POST(post());

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      ok: false,
      reason: "activity_unavailable",
    });
    expect(response.headers.get("cache-control")).toBe(NO_STORE);
    expect(state.logger.error).toHaveBeenCalledWith(
      "auth.session_activity_failed",
      expect.anything(),
    );
  });

  it("answers 503 when the session cannot be resolved", async () => {
    state.currentError = new Error("auth failed");

    const response = await POST(post());

    expect(response.status).toBe(503);
    expect(state.renew).not.toHaveBeenCalled();
  });
});
