// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- session and read stubs; no database is contacted. */

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  actor: null as any,
  watch: null as any,
  error: null as any,
}));

vi.mock("@/server/auth/session", () => ({
  getSessionActor: async () => state.actor,
}));

vi.mock("@/server/vendors/verification-watch", () => ({
  readVerificationWatch: async () => {
    if (state.error) throw state.error;
    return state.watch;
  },
}));

vi.mock("@/lib/logging/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

import { GET } from "@/app/api/vendor/onboarding/verification/status/route";

beforeEach(() => {
  state.actor = { id: "user_1", role: "VENDOR" };
  state.watch = { selfie: null, phoneOpened: false, frozen: false };
  state.error = null;
});

describe("GET /api/vendor/onboarding/verification/status", () => {
  it("answers a signed-in seller with the waiting state", async () => {
    state.watch = {
      selfie: {
        id: "doc_1",
        type: "SELFIE",
        contentType: "image/jpeg",
        byteSize: 123,
        createdAt: "2026-12-08T09:30:00.000Z",
      },
      phoneOpened: true,
      frozen: false,
    };

    const response = await GET();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true, ...state.watch });
  });

  it("is never cacheable, because a stale answer is the exact bug this route replaces", async () => {
    const cache = (await GET()).headers.get("cache-control");

    expect(cache).toContain("no-store");
    expect(cache).not.toMatch(/max-age=[1-9]/);
  });

  it("refuses a visitor with no session", async () => {
    state.actor = null;

    const response = await GET();

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ ok: false, reason: "unauthenticated" });
  });

  it("separates a shop that has no application from one whose read failed", async () => {
    state.watch = null;
    expect((await GET()).status).toBe(404);

    state.error = new Error("database unreachable");
    expect((await GET()).status).toBe(500);
  });
});
