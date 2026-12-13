// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  secret: "unit-test-auth-secret-0123456789",
  store: new Map<string, string>(),
}));

vi.mock("@/lib/config/env", () => ({
  getServerEnv: () => ({ AUTH_SECRET: state.secret }),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      state.store.has(name) ? { name, value: state.store.get(name)! } : undefined,
    set: (name: string, value: string) => {
      state.store.set(name, value);
    },
    delete: (name: string) => {
      state.store.delete(name);
    },
  }),
}));

import {
  SIGN_UP_INTENT_COOKIE,
  SIGN_UP_INTENT_MAX_AGE_SECONDS,
  parseSignUpIntent,
  readSignUpIntent,
  serializeSignUpIntent,
  writeSignUpIntentCookie,
} from "@/server/auth/sign-up-intent";

const HOUR_MS = 60 * 60 * 1000;

beforeEach(() => {
  state.store.clear();
});

describe("serializeSignUpIntent / parseSignUpIntent", () => {
  it("round-trips the role and return path", () => {
    const parsed = parseSignUpIntent(serializeSignUpIntent({ role: "SELLER", next: "/studio" }));

    expect(parsed).toMatchObject({ role: "SELLER", next: "/studio" });
    expect(parsed!.issuedAt).toBeLessThanOrEqual(Date.now());
  });

  it("drops a role that is not one of the three the wizard offers", () => {
    const raw = serializeSignUpIntent({ role: "ADMIN" });

    expect(parseSignUpIntent(raw)!.role).toBeUndefined();
  });

  it("refuses a tampered payload and a tampered signature", () => {
    const raw = serializeSignUpIntent({ role: "COURIER" });
    const [version, payload, signature] = raw.split(".");
    const forged = Buffer.from(
      JSON.stringify({ role: "ADMIN", next: null, iat: Date.now() }),
      "utf8",
    ).toString("base64url");

    expect(parseSignUpIntent(`${version}.${forged}.${signature}`)).toBeNull();
    expect(parseSignUpIntent(`${version}.${payload}.${"x".repeat(signature!.length)}`)).toBeNull();
  });

  it("refuses a cookie signed with another secret", () => {
    const raw = serializeSignUpIntent({ role: "SELLER" });
    state.secret = "a-different-secret-0123456789abcdef";

    expect(parseSignUpIntent(raw)).toBeNull();
  });

  it("expires with the cookie lifetime", () => {
    const issued = Date.now() - (SIGN_UP_INTENT_MAX_AGE_SECONDS + 60) * 1000;
    const raw = serializeSignUpIntent({ role: "SELLER" }, issued);

    expect(parseSignUpIntent(raw, issued + 11 * 60 * 1000)).toBeNull();
    expect(parseSignUpIntent(raw, issued + 60_000)!.role).toBe("SELLER");
    expect(SIGN_UP_INTENT_MAX_AGE_SECONDS * 1000).toBeLessThan(HOUR_MS);
  });

  it("keeps only a safe return path and tolerates junk", () => {
    expect(
      parseSignUpIntent(serializeSignUpIntent({ next: "//evil.example/x" }))!.next,
    ).toBeUndefined();
    expect(parseSignUpIntent(serializeSignUpIntent({ next: "/orders?tab=live" }))!.next).toBe(
      "/orders?tab=live",
    );
    // The OAuth leg of a QR handoff: the token rides the signed cookie, not a provider-visible URL.
    const handoff = "/courier/register/verification/handoff?handoff=" + "T".repeat(43);
    expect(parseSignUpIntent(serializeSignUpIntent({ role: "COURIER", next: handoff }))!.next).toBe(
      handoff,
    );
    expect(parseSignUpIntent("")).toBeNull();
    expect(parseSignUpIntent(undefined)).toBeNull();
    expect(parseSignUpIntent("v1.only-two-parts")).toBeNull();
    expect(parseSignUpIntent(`v1.${"!".repeat(2000)}.abc`)).toBeNull();
  });
});

describe("intent cookie", () => {
  it("is written, read once, and then gone", async () => {
    await writeSignUpIntentCookie({ role: "COURIER", next: "/account" });

    expect(state.store.has(SIGN_UP_INTENT_COOKIE)).toBe(true);
    expect(await readSignUpIntent()).toMatchObject({ role: "COURIER", next: "/account" });
    expect(state.store.has(SIGN_UP_INTENT_COOKIE)).toBe(false);
    expect(await readSignUpIntent()).toBeNull();
  });
});
