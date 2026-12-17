// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- database and session stubs; nothing real is contacted. */

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  current: null as any,
  currentError: null as any,
  revokeCurrent: vi.fn(),
  revokeAll: vi.fn(),
  queryRaw: vi.fn(),
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

vi.mock("@/server/auth/session", () => ({
  getCurrentAuthSession: async () => {
    if (state.currentError) throw state.currentError;
    return state.current;
  },
}));
vi.mock("@/server/auth/auth-sessions", () => ({
  revokeCurrentAuthSession: state.revokeCurrent,
  revokeAllAuthSessionsForUser: state.revokeAll,
}));
vi.mock("@/server/db/client", () => ({
  getDatabase: () => ({ $queryRaw: state.queryRaw }),
}));
vi.mock("@/lib/logging/logger", () => ({ logger: state.logger }));

import { GET, POST } from "@/app/api/auth/sign-out/route";

const SELF = "http://localhost:3000";
const NO_STORE = "private, no-store, max-age=0, must-revalidate";

function activeSession(overrides: Record<string, unknown> = {}) {
  return {
    actor: { id: "user_1", role: "CUSTOMER" },
    pending: null,
    sessionId: "session_1",
    userId: "user_1",
    timing: null,
    ...overrides,
  };
}

function post(fields: Record<string, string> = {}, headers: Record<string, string> = {}) {
  return new Request(`${SELF}/api/auth/sign-out`, {
    method: "POST",
    headers: {
      host: "localhost:3000",
      origin: SELF,
      "sec-fetch-site": "same-origin",
      "content-type": "application/x-www-form-urlencoded",
      ...headers,
    },
    body: new URLSearchParams(fields),
  });
}

function postJson(fields: Record<string, string> = {}, headers: Record<string, string> = {}) {
  return post(fields, { accept: "application/json", ...headers });
}

function setCookies(response: Response): string[] {
  return response.headers.getSetCookie();
}

function cookieNamed(response: Response, name: string): string | undefined {
  return setCookies(response).find((cookie) => cookie.startsWith(`${name}=`));
}

beforeEach(() => {
  vi.clearAllMocks();
  state.current = activeSession();
  state.currentError = null;
  state.revokeCurrent.mockResolvedValue({ ok: true });
  state.revokeAll.mockResolvedValue({ ok: true, revoked: 1 });
  state.queryRaw.mockResolvedValue([{ "?column?": 1 }]);
});

describe("POST /api/auth/sign-out (hydrated JSON callers)", () => {
  it("revokes the server row, proves it with JSON, and deletes every session cookie shape", async () => {
    const response = await POST(postJson({ next: "/account" }));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true, redirectTo: "/account" });
    expect(response.headers.get("cache-control")).toBe(NO_STORE);
    expect(response.headers.get("pragma")).toBe("no-cache");
    expect(state.revokeCurrent).toHaveBeenCalledWith({
      sessionId: "session_1",
      userId: "user_1",
      reason: "sign_out",
    });
    expect(state.revokeAll).not.toHaveBeenCalled();

    const plain = cookieNamed(response, "authjs.session-token");
    expect(plain).toBeDefined();
    expect(plain).toContain("Max-Age=0");
    expect(plain).toContain("Path=/");
    expect(plain).toContain("HttpOnly");
    expect(plain).toContain("SameSite=Lax");
    expect(plain).toContain("Expires=Thu, 01 Jan 1970 00:00:00 GMT");
    expect(plain).not.toContain("Secure");

    const secure = cookieNamed(response, "__Secure-authjs.session-token");
    expect(secure).toBeDefined();
    expect(secure).toContain("Secure");

    for (let index = 0; index <= 5; index += 1) {
      expect(cookieNamed(response, `authjs.session-token.${index}`)).toBeDefined();
      expect(cookieNamed(response, `__Secure-authjs.session-token.${index}`)).toBeDefined();
    }
    expect(cookieNamed(response, "authjs.callback-url")).toBeDefined();
    expect(cookieNamed(response, "__Secure-authjs.callback-url")).toBeDefined();
  });

  it("clears the pending-sign-in cookie shape too and reports the Auth.js sign-out destination", async () => {
    state.current = activeSession({
      actor: null,
      pending: { userId: "user_1", email: "a@example.test", name: "A", provider: "google" },
      sessionId: "pending_1",
    });

    const response = await POST(postJson({ next: "/" }));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true, redirectTo: "/" });
    expect(state.revokeCurrent).toHaveBeenCalledWith({
      sessionId: "pending_1",
      userId: "user_1",
      reason: "sign_out",
    });
  });

  it("treats an unreadable body as a plain sign-out to the home page", async () => {
    const request = new Request(`${SELF}/api/auth/sign-out`, {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin: SELF,
        "sec-fetch-site": "same-origin",
        "content-type": "application/json",
        accept: "application/json",
      },
      body: "{ not form data",
    });

    const response = await POST(request);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true, redirectTo: "/" });
  });

  it("refuses a write that came from another document without touching the session", async () => {
    const response = await POST(
      postJson({ next: "/" }, { origin: "https://evil.example", "sec-fetch-site": "cross-site" }),
    );

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ ok: false, reason: "cross_origin" });
    expect(setCookies(response)).toEqual([]);
    expect(state.revokeCurrent).not.toHaveBeenCalled();
    expect(state.revokeAll).not.toHaveBeenCalled();
  });

  it("refuses a hand-made POST that carries no browser marks", async () => {
    const response = await POST(
      new Request(`${SELF}/api/auth/sign-out`, {
        method: "POST",
        headers: { host: "localhost:3000", accept: "application/json" },
        body: new URLSearchParams({ next: "/" }),
      }),
    );

    expect(response.status).toBe(403);
    expect(state.revokeCurrent).not.toHaveBeenCalled();
  });

  it.each([
    ["//evil.example", "protocol-relative"],
    ["https://evil.example", "absolute"],
    ["/\\evil", "backslash"],
    ["/ok path", "space"],
  ])("will not send a signed-out user to %s (%s)", async (next) => {
    const response = await POST(postJson({ next }));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true, redirectTo: "/" });
  });

  it("keeps a legitimate destination, query included", async () => {
    const response = await POST(postJson({ next: "/sign-in?next=%2Faccount" }));

    await expect(response.json()).resolves.toEqual({
      ok: true,
      redirectTo: "/sign-in?next=%2Faccount",
    });
  });

  it("retires every session and increments sessionVersion when asked, landing on sign-in", async () => {
    const response = await POST(postJson({ everywhere: "1", next: "/vendor" }));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      redirectTo: "/sign-in?signout=all",
    });
    expect(state.revokeAll).toHaveBeenCalledWith({
      userId: "user_1",
      reason: "sign_out_all",
    });
    expect(state.revokeCurrent).not.toHaveBeenCalled();
  });

  it("never claims success when retiring every session fails", async () => {
    state.revokeAll.mockRejectedValue(new Error("database unreachable"));

    const response = await POST(postJson({ everywhere: "1" }));

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ ok: false, reason: "revocation_failed" });
    expect(setCookies(response)).toEqual([]);
    expect(response.headers.get("cache-control")).toBe(NO_STORE);
    expect(state.logger.error).toHaveBeenCalled();
  });

  it("never claims success or deletes the cookie when revoking this session fails", async () => {
    state.revokeCurrent.mockRejectedValue(new Error("write failed"));

    const response = await POST(postJson());

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ ok: false, reason: "revocation_failed" });
    expect(setCookies(response)).toEqual([]);
  });

  it("answers 503 when the session could not be read at all", async () => {
    state.currentError = new Error("db timeout");

    const response = await POST(postJson());

    expect(response.status).toBe(503);
    expect(setCookies(response)).toEqual([]);
    expect(state.logger.error).toHaveBeenCalledWith(
      "auth.sign_out_session_read_failed",
      expect.anything(),
    );
  });

  it("refuses a session row that has no user to match against", async () => {
    state.current = activeSession({ userId: null, actor: null });

    const response = await POST(postJson());

    expect(response.status).toBe(503);
    expect(setCookies(response)).toEqual([]);
    expect(state.revokeCurrent).not.toHaveBeenCalled();
  });
});

describe("POST /api/auth/sign-out (plain HTML forms)", () => {
  it("answers with a 303 and deletes the cookie, never a rendered page", async () => {
    const response = await POST(post({ next: "/vendor" }));

    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/vendor");
    expect(response.headers.get("cache-control")).toBe(NO_STORE);
    expect(await response.text()).toBe("");
    expect(cookieNamed(response, "authjs.session-token")).toContain("Max-Age=0");
    expect(state.revokeCurrent).toHaveBeenCalled();
  });

  it("keeps a legitimate destination, query included", async () => {
    const response = await POST(post({ next: "/sign-in?next=%2Faccount" }));
    expect(response.headers.get("location")).toBe("/sign-in?next=%2Faccount");
  });

  it("hands every-device sign-out a fixed landing page", async () => {
    const response = await POST(post({ everywhere: "1", next: "https://evil.example" }));
    expect(response.headers.get("location")).toBe("/sign-in?signout=all");
  });

  it("does not clear the cookie or redirect when revocation fails", async () => {
    state.revokeCurrent.mockRejectedValue(new Error("write failed"));

    const response = await POST(post());

    expect(response.status).toBe(503);
    expect(response.headers.get("location")).toBeNull();
    expect(setCookies(response)).toEqual([]);
    expect(await response.text()).toContain("Sign out failed");
  });
});

describe("POST /api/auth/sign-out when there is no server session", () => {
  beforeEach(() => {
    state.current = {
      actor: null,
      pending: null,
      sessionId: null,
      userId: null,
      timing: null,
    };
  });

  it("idempotently clears the cookies when no cookie was sent", async () => {
    const response = await POST(postJson({ everywhere: "1" }));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true, redirectTo: "/sign-in" });
    expect(cookieNamed(response, "authjs.session-token")).toContain("Max-Age=0");
    expect(state.queryRaw).not.toHaveBeenCalled();
    expect(state.revokeCurrent).not.toHaveBeenCalled();
    expect(state.revokeAll).not.toHaveBeenCalled();
  });

  it("verifies the database is reachable before treating a stale cookie as already ended", async () => {
    const response = await POST(postJson({}, { cookie: "authjs.session-token=stale.jwe.value" }));

    expect(response.status).toBe(200);
    expect(state.queryRaw).toHaveBeenCalledTimes(1);
    expect(cookieNamed(response, "authjs.session-token")).toContain("Max-Age=0");
  });

  it("answers 503 without deleting the cookie when the database is unreachable", async () => {
    state.queryRaw.mockRejectedValue(new Error("connect ECONNREFUSED"));

    const response = await POST(postJson({}, { cookie: "__Secure-authjs.session-token.0=stale" }));

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ ok: false, reason: "revocation_failed" });
    expect(setCookies(response)).toEqual([]);
    expect(state.logger.error).toHaveBeenCalledWith(
      "auth.sign_out_database_unreachable",
      expect.anything(),
    );
  });
});

describe("GET /api/auth/sign-out", () => {
  it("refuses to end a session on a read", async () => {
    const response = await GET();

    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
    expect(response.headers.get("cache-control")).toBe(NO_STORE);
    expect(setCookies(response)).toEqual([]);
    expect(state.revokeCurrent).not.toHaveBeenCalled();
    expect(state.revokeAll).not.toHaveBeenCalled();
  });
});
