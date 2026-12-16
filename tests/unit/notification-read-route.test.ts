// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- Route-level fakes; no session, database or network is touched. */

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  actor: null as any,
  sameOrigin: true,
  one: vi.fn(),
  all: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw { __redirect: url };
  },
}));

vi.mock("@/lib/logging/logger", () => ({
  logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}));

vi.mock("@/server/auth/session", () => ({ getSessionActor: async () => state.actor }));
vi.mock("@/server/security/request-origin", () => ({ isSameOriginWrite: () => state.sameOrigin }));
vi.mock("@/features/account/notifications", () => ({
  markAccountNotificationRead: state.one,
  markAllAccountNotificationsRead: state.all,
}));

import { POST as adminPost } from "@/app/api/admin/notifications/read/route";
import { POST as vendorPost } from "@/app/api/vendor/notifications/read/route";

const NOTICE = "766013d1-aa56-4bc9-baf2-cd7ff49221b2";

function post(fields: Record<string, string> = {}) {
  return new Request("http://127.0.0.1:3000/api/notifications/read", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields),
  });
}

function account(overrides: Record<string, unknown> = {}) {
  return {
    id: "user-1",
    name: "Test",
    email: "t@example.test",
    role: "CUSTOMER",
    status: "ACTIVE",
    vendor: null,
    ...overrides,
  };
}

/** `redirect()` never returns, so the destination is the thrown sentinel. */
async function landed(handler: (request: Request) => Promise<any>, request: Request) {
  try {
    const response = await handler(request);
    return { status: response.status as number, body: await response.json() };
  } catch (error: any) {
    return { redirected: error?.__redirect as string };
  }
}

beforeEach(() => {
  state.actor = null;
  state.sameOrigin = true;
  state.one.mockReset();
  state.one.mockResolvedValue(1);
  state.all.mockReset();
  state.all.mockResolvedValue(3);
});

describe("destination by role", () => {
  /**
   * The write has always been scoped to the session's own rows; what was wrong was the destination. One
   * hard-coded seller inbox answered every role, so an administrator, a courier and a buyer each got
   * bounced by a workspace that was never theirs.
   */
  const cases = [
    ["ADMIN", `/admin/notifications/${NOTICE}`],
    ["VENDOR", `/vendor/notifications/${NOTICE}`],
    ["COURIER", `/courier/notifications/${NOTICE}`],
    ["CUSTOMER", `/account/notifications/${NOTICE}`],
  ] as const;

  it.each(cases)("settles a %s notice on that role's own surface", async (role, expected) => {
    state.actor = account({ role });
    const outcome = await landed(vendorPost, post({ id: NOTICE }));

    expect(outcome.redirected).toBe(expected);
    expect(state.one).toHaveBeenCalledWith("user-1", NOTICE);
  });

  it.each(cases)("sends a mark-all %s back to that role's inbox", async (role, expected) => {
    state.actor = account({ role });
    const outcome = await landed(vendorPost, post());

    expect(outcome.redirected).toBe(expected.replace(`/${NOTICE}`, ""));
    expect(state.all).toHaveBeenCalledWith("user-1");
    expect(state.one).not.toHaveBeenCalled();
  });

  it("refuses a destination a post could have supplied", async () => {
    state.actor = account({ role: "CUSTOMER" });
    const outcome = await landed(vendorPost, post({ id: NOTICE, next: "/admin/users" }));

    // `next` is not a field the route reads, so an unrelated role's surface cannot be reached by post.
    expect(outcome.redirected).toBe(`/account/notifications/${NOTICE}`);
  });

  it("rejects a payload whose id is not a notification id without writing", async () => {
    state.actor = account({ role: "VENDOR" });
    const outcome = await landed(vendorPost, post({ id: "../../etc/passwd" }));

    expect(outcome).toMatchObject({ status: 400 });
    expect(state.one).not.toHaveBeenCalled();
  });
});

describe("administrator endpoint", () => {
  it("answers an administrator on the admin surface", async () => {
    state.actor = account({ role: "ADMIN" });
    const outcome = await landed(adminPost, post({ id: NOTICE }));

    expect(outcome.redirected).toBe(`/admin/notifications/${NOTICE}`);
    expect(state.one).toHaveBeenCalledWith("user-1", NOTICE);
  });

  it("keeps a signed-in non-administer off an admin-workspace endpoint", async () => {
    state.actor = account({ role: "VENDOR" });
    const outcome = await landed(adminPost, post({ id: NOTICE }));

    expect(outcome).toMatchObject({ status: 403, body: { reason: "forbidden" } });
    expect(state.one).not.toHaveBeenCalled();
  });

  it("refuses a suspended administrator rather than crashing on the policy helper", async () => {
    state.actor = account({ role: "ADMIN", status: "SUSPENDED" });
    const outcome = await landed(adminPost, post({ id: NOTICE }));

    expect(outcome).toMatchObject({ status: 403 });
    expect(state.one).not.toHaveBeenCalled();
  });
});

describe("guards ahead of the write", () => {
  it("refuses a cross-origin post for every surface", async () => {
    state.actor = account({ role: "ADMIN" });
    state.sameOrigin = false;

    expect(await landed(adminPost, post({ id: NOTICE }))).toMatchObject({
      status: 403,
      body: { reason: "cross_origin" },
    });
    expect(await landed(vendorPost, post())).toMatchObject({ status: 403 });
    expect(state.one).not.toHaveBeenCalled();
    expect(state.all).not.toHaveBeenCalled();
  });

  it("returns each endpoint's own inbox to a visitor whose session has gone", async () => {
    expect(await landed(vendorPost, post({ id: NOTICE }))).toMatchObject({
      redirected: "/sign-in?next=%2Fvendor%2Fnotifications",
    });
    expect(await landed(adminPost, post({ id: NOTICE }))).toMatchObject({
      redirected: "/sign-in?next=%2Fadmin%2Fnotifications",
    });
    expect(state.one).not.toHaveBeenCalled();
  });
});
