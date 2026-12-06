// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- Route handler stubs; no database is contacted. */

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  actor: null as any,
  outcome: null as any,
  calls: [] as any[],
  allowed: true,
  error: null as any,
}));

vi.mock("@/server/auth/session", () => ({
  getSessionActor: async () => state.actor,
}));

vi.mock("@/server/vendors/drafts", () => ({
  applyOnboardingDraft: async (input: any) => {
    state.calls.push(input);
    if (state.error) throw state.error;
    return state.outcome;
  },
}));

vi.mock("@/server/security/rate-limit", () => ({
  consumeRateLimits: () => state.allowed,
  getClientAddress: async () => "127.0.0.1",
}));

vi.mock("@/i18n/server", () => ({
  getServerI18n: async () => ({ t: (key: string) => key }),
}));

vi.mock("@/lib/logging/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

import { POST } from "@/app/api/vendor/onboarding/draft/route";

/**
 * Next builds `request.url` from the server's own canonical address, so in development a page at
 * `http://127.0.0.1:3000` posts a request whose url says `http://localhost:3000`. Every request
 * here is built the same way to keep that difference in play.
 */
const SERVER_URL = "http://localhost:3000/api/vendor/onboarding/draft";
const BROWSER_HOST = "127.0.0.1:3000";

function request(input: { headers?: Record<string, string>; body?: string; url?: string }) {
  return {
    method: "POST",
    url: input.url ?? SERVER_URL,
    headers: new Headers(input.headers ?? {}),
    text: async () => input.body ?? "",
  } as unknown as Request;
}

/** The headers a real same-origin form submit carries. */
function formRequest(values: Record<string, unknown> = { companyName: "Amina Foods" }) {
  return request({
    url: `http://${BROWSER_HOST}/api/vendor/onboarding/draft`,
    headers: {
      origin: `http://${BROWSER_HOST}`,
      host: BROWSER_HOST,
      "sec-fetch-site": "same-origin",
      "content-type": "application/json",
    },
    body: JSON.stringify({ step: "company", values }),
  });
}

async function statusOf(res: Response, body?: unknown) {
  return { status: res.status, body: body ?? (await res.json()) };
}

beforeEach(() => {
  vi.clearAllMocks();
  state.actor = { id: "seller-1", role: "CUSTOMER", vendor: { id: "vendor-1" } };
  state.outcome = { ok: true, savedAt: "2026-12-06T10:00:00.000Z", changed: ["companyName"] };
  state.calls = [];
  state.allowed = true;
  state.error = null;
});

describe("onboarding draft route", () => {
  it("accepts the auto-save a browser sends from the studio address", async () => {
    const res = await POST(formRequest());
    expect(await statusOf(res)).toEqual({
      status: 200,
      body: { ok: true, savedAt: "2026-12-06T10:00:00.000Z" },
    });

    // The actor, not the body, decides whose row is written.
    expect(state.calls).toEqual([
      {
        actorId: "seller-1",
        step: "company",
        values: { companyName: "Amina Foods" },
        t: expect.any(Function),
      },
    ]);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });

  it("accepts the same save when Next reports its own localhost url", async () => {
    // Regression: comparing `Origin` to `new URL(request.url).origin` alone rejected every real
    // keystroke as soon as the studio was opened by address instead of name.
    const res = await POST(
      request({
        headers: {
          origin: `http://${BROWSER_HOST}`,
          host: BROWSER_HOST,
          "sec-fetch-site": "same-origin",
          "content-type": "application/json",
        },
        body: JSON.stringify({ step: "shop", values: { shopName: "Amina Basket" } }),
      }),
    );

    expect(res.status).toBe(200);
    expect(state.calls[0].step).toBe("shop");
  });

  it("rejects a write from another site", async () => {
    // Control: the same body from this site's own page is accepted.
    const res = await POST(formRequest({ companyName: "Injected" }));
    // A page on another host stamps its own Origin; no script can choose that header.
    const evil = await POST(
      request({
        headers: {
          origin: "https://seller-portal.example",
          host: BROWSER_HOST,
          "sec-fetch-site": "cross-site",
          "content-type": "application/json",
        },
        body: JSON.stringify({ step: "company", values: { companyName: "Injected" } }),
      }),
    );

    expect(res.status).toBe(200);
    expect(await statusOf(evil)).toEqual({
      status: 403,
      body: { ok: false, reason: "cross-origin" },
    });
    expect(state.calls).toHaveLength(1);
  });

  it("rejects a scripted request that sends no Origin", async () => {
    // `curl` with a stolen cookie: the session resolves, but a browser would have stamped Origin
    // and Sec-Fetch-Site on its own.
    const res = await POST(
      request({
        headers: { host: BROWSER_HOST, "content-type": "application/json" },
        body: JSON.stringify({ step: "company", values: { companyName: "Stolen" } }),
      }),
    );

    expect(res.status).toBe(403);
    expect(state.calls).toHaveLength(0);
  });

  it("rejects an unparseable Origin", async () => {
    const res = await POST(
      request({
        headers: { origin: "not a url", host: BROWSER_HOST },
        body: JSON.stringify({ step: "company", values: {} }),
      }),
    );

    expect(res.status).toBe(403);
    expect(state.calls).toHaveLength(0);
  });

  it("answers an anonymous visitor before anything else", async () => {
    state.actor = null;

    const res = await POST(formRequest());
    expect(await statusOf(res)).toEqual({
      status: 401,
      body: { ok: false, reason: "unauthenticated" },
    });
    expect(state.calls).toHaveLength(0);
  });

  it("refuses a body that is not a draft", async () => {
    const empty = await POST(formRequest());
    const emptyBody = await POST(
      request({
        headers: { origin: `http://${BROWSER_HOST}`, host: BROWSER_HOST },
        body: "",
      }),
    );
    const notJson = await POST(
      request({
        headers: { origin: `http://${BROWSER_HOST}`, host: BROWSER_HOST },
        body: "<html>hello</html>",
      }),
    );
    const wrongStep = await POST(
      request({
        headers: { origin: `http://${BROWSER_HOST}`, host: BROWSER_HOST },
        body: JSON.stringify({ step: "verification", values: {} }),
      }),
    );
    const tooLarge = await POST(
      request({
        headers: { origin: `http://${BROWSER_HOST}`, host: BROWSER_HOST },
        body: JSON.stringify({ step: "company", values: { companyName: "x".repeat(40_000) } }),
      }),
    );

    expect(emptyBody.status).toBe(413);
    expect(notJson.status).toBe(400);
    expect(wrongStep.status).toBe(400);
    expect(tooLarge.status).toBe(413);
    expect(await statusOf(empty)).toMatchObject({ status: 200 });
    expect(state.calls).toHaveLength(1);
  });

  it("refuses a seller who is typing too fast", async () => {
    state.allowed = false;

    const res = await POST(formRequest());
    expect(await statusOf(res)).toEqual({
      status: 429,
      body: { ok: false, reason: "rate_limited" },
    });
    expect(state.calls).toHaveLength(0);
  });

  it("carries each rejection reason to the status the hook expects", async () => {
    const cases: [any, number, string][] = [
      [
        { ok: false, reason: "invalid", fieldErrors: { companyName: "validation.maxCharacters" } },
        422,
        "invalid",
      ],
      [{ ok: false, reason: "step-closed" }, 409, "step-closed"],
      [{ ok: false, reason: "no-row" }, 404, "no-row"],
    ];

    for (const [outcome, status, reason] of cases) {
      state.outcome = outcome;
      const res = await POST(formRequest());
      expect(res.status).toBe(status);
      expect(await res.json()).toMatchObject({ ok: false, reason });
    }
  });

  it("reports a storage failure without leaking the error", async () => {
    state.error = new Error("connection pool exhausted: postgres://user:secret@host/db");

    const res = await POST(formRequest());
    expect(await statusOf(res)).toEqual({ status: 500, body: { ok: false, reason: "storage" } });
  });
});
