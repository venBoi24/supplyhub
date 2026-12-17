// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- session row stubs; nothing real is contacted. */

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  current: null as any,
  row: null as any,
  currentError: null as any,
  readError: null as any,
  read: vi.fn(),
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

vi.mock("@/server/auth/session", () => ({
  getCurrentAuthSession: async () => {
    if (state.currentError) throw state.currentError;
    return state.current;
  },
}));
vi.mock("@/server/auth/auth-sessions", () => ({
  readAuthSession: async (sessionId: string) => {
    state.read(sessionId);
    if (state.readError) throw state.readError;
    return state.row;
  },
}));
vi.mock("@/lib/logging/logger", () => ({ logger: state.logger }));

import { GET } from "@/app/api/auth/session/status/route";

const NO_STORE = "private, no-store, max-age=0, must-revalidate";

function row(overrides: Record<string, unknown> = {}) {
  const now = Date.now();
  return {
    id: "session_1",
    userId: "user_1",
    sessionVersionAtIssue: 2,
    createdAt: new Date(now - 10_000),
    lastActivityAt: new Date(now - 10_000),
    idleExpiresAt: new Date(now + 5 * 60 * 1000 - 10_000),
    absoluteExpiresAt: new Date(now + 7 * 24 * 60 * 60 * 1000),
    revokedAt: null,
    revokedReason: null,
    ...overrides,
  };
}

function activeCurrent() {
  return {
    actor: { id: "user_1", role: "CUSTOMER" },
    pending: null,
    sessionId: "session_1",
    userId: "user_1",
    timing: null,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  state.current = activeCurrent();
  state.row = row();
  state.currentError = null;
  state.readError = null;
});

describe("GET /api/auth/session/status", () => {
  it("reports the active phase and server-clock timing without writing", async () => {
    const response = await GET();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe(NO_STORE);
    expect(response.headers.get("pragma")).toBe("no-cache");
    const body = await response.json();
    expect(body).toMatchObject({
      authenticated: true,
      phase: "active",
      timing: {
        idleExpiresAt: state.row.idleExpiresAt.toISOString(),
        hardExpiresAt: new Date(state.row.idleExpiresAt.getTime() + 30_000).toISOString(),
        warningMs: 5 * 60 * 1000,
        graceMs: 30_000,
      },
    });
    expect(typeof body.timing.serverNow).toBe("string");
    expect(state.read).toHaveBeenCalledWith("session_1");
  });

  it("reports warning while inside the 30 second grace window after idle expiry", async () => {
    const now = Date.now();
    state.row = row({
      lastActivityAt: new Date(now - 5 * 60 * 1000 - 10_000),
      idleExpiresAt: new Date(now - 10_000),
      absoluteExpiresAt: new Date(now + 60 * 60 * 1000),
    });

    const response = await GET();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      authenticated: true,
      phase: "warning",
    });
  });

  it("reports signed out after the grace window has passed", async () => {
    const now = Date.now();
    state.row = row({
      lastActivityAt: new Date(now - 5 * 60 * 1000 - 40_000),
      idleExpiresAt: new Date(now - 31_000),
      absoluteExpiresAt: new Date(now + 60 * 60 * 1000),
    });

    const response = await GET();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      authenticated: false,
      reason: "idle_expired",
    });
  });

  it("reports signed out for a missing, revoked or mismatched row", async () => {
    state.row = null;
    await expect((await GET()).json()).resolves.toEqual({ authenticated: false });

    state.row = row({ revokedAt: new Date() });
    await expect((await GET()).json()).resolves.toEqual({ authenticated: false });

    state.row = row({ userId: "someone_else" });
    await expect((await GET()).json()).resolves.toEqual({ authenticated: false });
  });

  it("reports a pending social sign-in without treating it as authenticated", async () => {
    state.current = {
      actor: null,
      pending: { userId: "user_1", email: "a@example.test", name: "A", provider: "google" },
      sessionId: "pending_1",
      userId: "user_1",
      timing: null,
    };

    const response = await GET();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ authenticated: false, pending: true });
    expect(state.read).not.toHaveBeenCalled();
  });

  it("reports unauthenticated without reading a row when there is no session", async () => {
    state.current = {
      actor: null,
      pending: null,
      sessionId: null,
      userId: null,
      timing: null,
    };

    const response = await GET();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ authenticated: false, pending: false });
    expect(state.read).not.toHaveBeenCalled();
  });

  it("answers 503 rather than claiming signed out when the status cannot be read", async () => {
    state.readError = new Error("db unavailable");

    const response = await GET();

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ ok: false, reason: "status_unavailable" });
    expect(response.headers.get("cache-control")).toBe(NO_STORE);
    expect(state.logger.error).toHaveBeenCalledWith(
      "auth.session_status_failed",
      expect.anything(),
    );
  });

  it("answers 503 when the current session itself cannot be resolved", async () => {
    state.currentError = new Error("auth failed");

    const response = await GET();

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ ok: false, reason: "status_unavailable" });
  });
});
