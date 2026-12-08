// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- cookie and database stubs; nothing real is contacted. */

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  actor: null as any,
  signOut: vi.fn(),
  userUpdate: vi.fn(),
  updateError: null as any,
}));

// next-auth resolves `next/server` at import time, which node ESM cannot find here, and the route only
// needs the one helper that deletes the session cookie.
vi.mock("@/server/auth/config", () => ({ signOut: state.signOut }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));
vi.mock("@/server/auth/session", () => ({ getSessionActor: async () => state.actor }));
vi.mock("@/lib/logging/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));
vi.mock("@/server/db/client", () => ({
  getDatabase: () => ({
    user: {
      update: async (args: any) => {
        if (state.updateError) throw state.updateError;
        return state.userUpdate(args);
      },
    },
  }),
}));

import { GET, POST } from "@/app/api/auth/sign-out/route";

const SELF = "http://localhost:3000";

function post(fields: Record<string, string> = {}, headers: Record<string, string> = {}) {
  const body = new URLSearchParams(fields);

  return new Request(`${SELF}/api/auth/sign-out`, {
    method: "POST",
    headers: {
      host: "localhost:3000",
      origin: SELF,
      "sec-fetch-site": "same-origin",
      "content-type": "application/x-www-form-urlencoded",
      ...headers,
    },
    body,
  });
}

/** The route answers a form submission with a redirect, which Next reports by throwing. */
async function target(request: Request): Promise<string> {
  try {
    await POST(request);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.startsWith("redirect:")) return message.slice("redirect:".length);
    throw error;
  }
  throw new Error("the route answered without a destination");
}

beforeEach(() => {
  vi.clearAllMocks();
  state.actor = { id: "user_1", role: "CUSTOMER" };
  state.updateError = null;
  state.signOut.mockResolvedValue(undefined);
});

describe("POST /api/auth/sign-out", () => {
  it("clears the session and lands on the public home page", async () => {
    expect(await target(post({ next: "/" }))).toBe("/");
    // No redirect inside the helper: the reply must not carry a rendered page, which is what made a
    // working sign-out sit on screen unchanged for seconds.
    expect(state.signOut).toHaveBeenCalledWith({ redirect: false });
    expect(state.userUpdate).not.toHaveBeenCalled();
  });

  it("refuses a write that came from another document", async () => {
    const response = await POST(
      post({ next: "/" }, { origin: "https://evil.example", "sec-fetch-site": "cross-site" }),
    );

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ ok: false, reason: "cross_origin" });
    expect(state.signOut).not.toHaveBeenCalled();
  });

  it("refuses a request a page could not have made, because a hand-made POST carries no browser marks", async () => {
    const response = await POST(
      new Request(`${SELF}/api/auth/sign-out`, {
        method: "POST",
        headers: { host: "localhost:3000" },
        body: new URLSearchParams({ next: "/" }),
      }),
    );

    expect(response.status).toBe(403);
    expect(state.signOut).not.toHaveBeenCalled();
  });

  it.each([
    ["//evil.example", "protocol-relative"],
    ["https://evil.example", "absolute"],
    ["/\\evil", "backslash"],
    ["/ok path", "space"],
  ])("will not send a signed-out user to %s (%s)", async (next) => {
    expect(await target(post({ next }))).toBe("/");
  });

  it("keeps a legitimate destination, query included", async () => {
    expect(await target(post({ next: "/sign-in?next=%2Faccount" }))).toBe(
      "/sign-in?next=%2Faccount",
    );
  });

  it("retires every other device when asked, and says so by where it lands", async () => {
    expect(await target(post({ everywhere: "1", next: "/" }))).toBe("/sign-in?signout=all");

    expect(state.userUpdate).toHaveBeenCalledWith({
      where: { id: "user_1" },
      data: { sessionVersion: { increment: 1 } },
    });
    expect(state.signOut).toHaveBeenCalledWith({ redirect: false });
  });

  it("still ends the local session when the database cannot be reached", async () => {
    state.updateError = new Error("database unreachable");

    expect(await target(post({ everywhere: "1" }))).toBe("/sign-in?signout=all");
    expect(state.signOut).toHaveBeenCalledWith({ redirect: false });
  });

  it("sends a visitor with no session to the sign-in page instead of bumping a row", async () => {
    state.actor = null;

    expect(await target(post({ everywhere: "1" }))).toBe("/sign-in");
    expect(state.userUpdate).not.toHaveBeenCalled();
    expect(state.signOut).not.toHaveBeenCalled();
  });

  it("treats a body it cannot read as a plain sign-out", async () => {
    const request = new Request(`${SELF}/api/auth/sign-out`, {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin: SELF,
        "sec-fetch-site": "same-origin",
        "content-type": "application/json",
      },
      body: "{ not form data",
    });

    expect(await target(request)).toBe("/");
    expect(state.signOut).toHaveBeenCalledWith({ redirect: false });
  });
});

describe("GET /api/auth/sign-out", () => {
  it("refuses to end a session on a read", async () => {
    const response = await GET();

    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
    expect(state.signOut).not.toHaveBeenCalled();
  });
});
