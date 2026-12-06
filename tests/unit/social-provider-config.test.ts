// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createSocialProviders,
  listEnabledSocialProviders,
} from "@/server/auth/providers";

const BASE_ENV: Record<string, string> = {
  NODE_ENV: "test",
  DATABASE_URL: "postgresql://user:password@media.example.com:5432/postgres",
  AUTH_SECRET: "unit-test-secret-value-that-is-long-enough",
  NEXT_PUBLIC_SITE_URL: "https://supplyhub.example",
};

const GOOGLE_KEYS = ["AUTH_GOOGLE_CLIENT_ID", "AUTH_GOOGLE_CLIENT_SECRET"] as const;
const CONTROLLED_KEYS: readonly string[] = [...GOOGLE_KEYS, ...Object.keys(BASE_ENV)];
const saved = new Map<string, string | undefined>();

beforeEach(() => {
  for (const key of CONTROLLED_KEYS) {
    saved.set(key, process.env[key]);
    delete process.env[key];
  }
  Object.assign(process.env, BASE_ENV);
});

afterEach(() => {
  for (const key of CONTROLLED_KEYS) {
    const value = saved.get(key);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

async function loadEnv() {
  vi.resetModules();
  const { getServerEnv } = await import("@/lib/config/env");
  return getServerEnv();
}

describe("social provider configuration", () => {
  it("boots with no Google credentials and offers no provider", async () => {
    const env = await loadEnv();

    expect(env.AUTH_GOOGLE_CLIENT_ID).toBeUndefined();
    expect(listEnabledSocialProviders(env)).toEqual([]);
    expect(createSocialProviders(env)).toEqual([]);
  });

  it("offers Google once both credentials are present", async () => {
    process.env.AUTH_GOOGLE_CLIENT_ID = "client-id.apps.googleusercontent.com";
    process.env.AUTH_GOOGLE_CLIENT_SECRET = "secret";

    const env = await loadEnv();
    const providers = createSocialProviders(env);

    expect(listEnabledSocialProviders(env)).toEqual([
      { id: "google", labelKey: "auth.continueWithGoogle" },
    ]);
    expect(providers).toHaveLength(1);
    expect(providers[0]?.id).toBe("google");
    expect(providers[0]?.options?.clientId).toBe("client-id.apps.googleusercontent.com");
  });

  it("refuses half a configuration instead of rendering a button that cannot work", async () => {
    process.env.AUTH_GOOGLE_CLIENT_ID = "client-id.apps.googleusercontent.com";

    await expect(loadEnv()).rejects.toThrow(/AUTH_GOOGLE_CLIENT_SECRET/);
  });
});
