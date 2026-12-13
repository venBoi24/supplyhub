// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  secret: "cron-secret-0123456789abcdef" as string | undefined,
  ticks: 0,
}));

vi.mock("@/lib/config/env", () => ({
  getServerEnv: () => ({ DELIVERY_CRON_SECRET: state.secret }),
}));

vi.mock("@/server/delivery/matching", () => ({
  tickMatching: async () => {
    state.ticks += 1;
    return { expired: 0, offered: 0, exhausted: 0 };
  },
}));

import { GET } from "@/app/api/delivery/matching/cron/route";

function request(headers: Record<string, string> = {}) {
  return new Request("http://localhost/api/delivery/matching/cron", { headers });
}

describe("matching cron route", () => {
  beforeEach(() => {
    state.secret = "cron-secret-0123456789abcdef";
    state.ticks = 0;
  });

  it("stays inert when no cron secret is configured", async () => {
    state.secret = undefined;

    const response = await GET(request({ authorization: "Bearer anything" }));

    expect(response.status).toBe(503);
    expect(state.ticks).toBe(0);
  });

  it("refuses a missing or wrong bearer token without sweeping", async () => {
    expect((await GET(request())).status).toBe(401);
    expect((await GET(request({ authorization: "Bearer wrong-secret" }))).status).toBe(401);
    expect(state.ticks).toBe(0);
  });

  it("runs the sweep for the configured secret", async () => {
    const response = await GET(request({ authorization: `Bearer ${state.secret}` }));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ ok: true, expired: 0 });
    expect(state.ticks).toBe(1);
  });
});
