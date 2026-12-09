// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ServerEnv } from "@/lib/config/env";

vi.mock("server-only", () => ({}));

import {
  buildLynxPayConfig,
  PaymentConfigurationError,
  resolveLynxPayEnvironment,
} from "@/server/payments/config";

const LIVE_KEY = "lynx_live_sk_a_live_key_value_for_tests";
const SANDBOX_KEY = "lynx_test_sk_a_sandbox_key_value_for_tests";
const SIGNING_SECRET = "unit-test-request-signing-secret";
const WEBHOOK_SECRET = "unit-test-webhook-secret";

function paymentEnv(overrides: Record<string, unknown> = {}): ServerEnv {
  return { NODE_ENV: "test", ...overrides } as unknown as ServerEnv;
}

type DeploymentSignal = Parameters<typeof resolveLynxPayEnvironment>[0];

const PREVIEW: DeploymentSignal = {
  NODE_ENV: "production",
  VERCEL: "1",
  VERCEL_ENV: "preview",
};
const PRODUCTION: DeploymentSignal = {
  NODE_ENV: "production",
  VERCEL: "1",
  VERCEL_ENV: "production",
};

describe("resolveLynxPayEnvironment", () => {
  it("runs local development and test suites in sandbox", () => {
    expect(resolveLynxPayEnvironment({ NODE_ENV: "development" })).toEqual({
      mode: "sandbox",
      deployed: false,
    });
    expect(resolveLynxPayEnvironment({ NODE_ENV: "test" })).toEqual({
      mode: "sandbox",
      deployed: false,
    });
  });

  it("runs a Vercel Preview deployment in sandbox despite its production NODE_ENV", () => {
    expect(resolveLynxPayEnvironment(PREVIEW)).toEqual({ mode: "sandbox", deployed: true });
  });

  it("runs a Vercel development deployment in sandbox", () => {
    expect(
      resolveLynxPayEnvironment({ NODE_ENV: "production", VERCEL: "1", VERCEL_ENV: "development" }),
    ).toEqual({ mode: "sandbox", deployed: true });
  });

  it("requires live credentials on Vercel Production", () => {
    expect(resolveLynxPayEnvironment(PRODUCTION)).toEqual({ mode: "live", deployed: true });
  });

  it("requires live credentials on a self-hosted production process", () => {
    expect(resolveLynxPayEnvironment({ NODE_ENV: "production" })).toEqual({
      mode: "live",
      deployed: false,
    });
  });

  it("fails closed to live when a deployment claims Vercel without naming its environment", () => {
    expect(resolveLynxPayEnvironment({ NODE_ENV: "development", VERCEL: "1" })).toEqual({
      mode: "live",
      deployed: true,
    });
  });
});

describe("buildLynxPayConfig", () => {
  it("never borrows the published demo credentials for a deployed preview", () => {
    expect(() => buildLynxPayConfig(paymentEnv(PREVIEW))).toThrow(PaymentConfigurationError);
    expect(() => buildLynxPayConfig(paymentEnv(PREVIEW))).toThrow(/incomplete/);
  });

  it("accepts a sandbox key pair on a deployed preview", () => {
    const config = buildLynxPayConfig(
      paymentEnv({
        ...PREVIEW,
        LYNXPAY_API_KEY: SANDBOX_KEY,
        LYNXPAY_SIGNING_SECRET: SIGNING_SECRET,
      }),
    );

    expect(config.mode).toBe("sandbox");
    expect(config.apiKey).toBe(SANDBOX_KEY);
    expect(config.signingSecret).toBe(SIGNING_SECRET);
  });

  it("rejects a live key presented to a sandbox preview", () => {
    expect(() =>
      buildLynxPayConfig(
        paymentEnv({
          ...PREVIEW,
          LYNXPAY_API_KEY: LIVE_KEY,
          LYNXPAY_SIGNING_SECRET: SIGNING_SECRET,
        }),
      ),
    ).toThrow(/live keys cannot be used as sandbox credentials/);
  });

  it("rejects a sandbox key on Vercel Production", () => {
    expect(() =>
      buildLynxPayConfig(
        paymentEnv({
          ...PRODUCTION,
          LYNXPAY_API_KEY: SANDBOX_KEY,
          LYNXPAY_SIGNING_SECRET: SIGNING_SECRET,
        }),
      ),
    ).toThrow(/sandbox keys are disabled on Production/);
  });

  it("rejects a sandbox key on a self-hosted production process", () => {
    expect(() =>
      buildLynxPayConfig(
        paymentEnv({
          NODE_ENV: "production",
          LYNXPAY_API_KEY: SANDBOX_KEY,
          LYNXPAY_SIGNING_SECRET: SIGNING_SECRET,
        }),
      ),
    ).toThrow(/sandbox keys are disabled on Production/);
  });

  it("accepts the live pair on Vercel Production", () => {
    const config = buildLynxPayConfig(
      paymentEnv({
        ...PRODUCTION,
        LYNXPAY_API_KEY: LIVE_KEY,
        LYNXPAY_SIGNING_SECRET: SIGNING_SECRET,
      }),
    );

    expect(config.mode).toBe("live");
    expect(config.apiKey).toBe(LIVE_KEY);
  });

  it("still refuses a live key on Production when the signing secret is missing", () => {
    expect(() =>
      buildLynxPayConfig(paymentEnv({ ...PRODUCTION, LYNXPAY_API_KEY: LIVE_KEY })),
    ).toThrow(PaymentConfigurationError);
  });

  it("falls back to the published sandbox credentials only for local development", () => {
    const config = buildLynxPayConfig(paymentEnv({ NODE_ENV: "development" }));

    expect(config.mode).toBe("sandbox");
    expect(config.apiKey).toMatch(/^lynx_test_sk_/);
    expect(config.signingSecret).toBeTruthy();
  });

  it("honours the lowercase legacy API key alias on a deployed preview", () => {
    const config = buildLynxPayConfig(
      paymentEnv({
        ...PREVIEW,
        lynpay_api_key: SANDBOX_KEY,
        LYNXPAY_SIGNING_SECRET: SIGNING_SECRET,
      }),
    );

    expect(config.apiKey).toBe(SANDBOX_KEY);
  });

  it("prefers the canonical API key over the legacy alias", () => {
    const config = buildLynxPayConfig(
      paymentEnv({
        ...PREVIEW,
        LYNXPAY_API_KEY: SANDBOX_KEY,
        lynpay_api_key: "lynx_test_sk_the_legacy_alias",
        LYNXPAY_SIGNING_SECRET: SIGNING_SECRET,
      }),
    );

    expect(config.apiKey).toBe(SANDBOX_KEY);
  });

  it("keeps the webhook secret separate from the request signing secret", () => {
    const config = buildLynxPayConfig(
      paymentEnv({
        ...PREVIEW,
        LYNXPAY_API_KEY: SANDBOX_KEY,
        LYNXPAY_SIGNING_SECRET: SIGNING_SECRET,
      }),
    );

    expect(config.webhookSecret).toBeNull();
    expect(config.webhookSecret).not.toBe(config.signingSecret);
  });

  it("resolves the webhook secret through its legacy alias", () => {
    const config = buildLynxPayConfig(
      paymentEnv({
        ...PREVIEW,
        LYNXPAY_API_KEY: SANDBOX_KEY,
        LYNXPAY_SIGNING_SECRET: SIGNING_SECRET,
        lynxpay_webhook_api_key: WEBHOOK_SECRET,
      }),
    );

    expect(config.webhookSecret).toBe(WEBHOOK_SECRET);
  });

  it("prefers the canonical webhook secret over the legacy alias", () => {
    const config = buildLynxPayConfig(
      paymentEnv({
        ...PREVIEW,
        LYNXPAY_API_KEY: SANDBOX_KEY,
        LYNXPAY_SIGNING_SECRET: SIGNING_SECRET,
        LYNXPAY_WEBHOOK_SECRET: WEBHOOK_SECRET,
        lynxpay_webhook_api_key: "the-legacy-webhook-value",
        LYNXPAY_WEBHOOK_SECRET_PREVIOUS: "the-previous-webhook-value",
      }),
    );

    expect(config.webhookSecret).toBe(WEBHOOK_SECRET);
    expect(config.webhookSecretPrevious).toBe("the-previous-webhook-value");
  });

  it("strips trailing slashes from a configured base URL", () => {
    const config = buildLynxPayConfig(
      paymentEnv({
        ...PREVIEW,
        LYNXPAY_API_KEY: SANDBOX_KEY,
        LYNXPAY_SIGNING_SECRET: SIGNING_SECRET,
        LYNXPAY_BASE_URL: "https://api.lynxpay.africa/",
      }),
    );

    expect(config.baseUrl).toBe("https://api.lynxpay.africa");
  });
});

describe("validated environment carries the deployment signal", () => {
  const CONTROLLED_KEYS = [
    "NODE_ENV",
    "DATABASE_URL",
    "AUTH_SECRET",
    "NEXT_PUBLIC_SITE_URL",
    "VERCEL",
    "VERCEL_ENV",
  ] as const;
  const saved = new Map<string, string | undefined>();
  // Next's route types freeze NODE_ENV on process.env, so the suite writes through a plain view.
  const envBag = process.env as Record<string, string | undefined>;

  beforeEach(() => {
    for (const key of CONTROLLED_KEYS) {
      saved.set(key, process.env[key]);
      delete process.env[key];
    }

    envBag.NODE_ENV = "test";
    process.env.DATABASE_URL = "postgresql://user:password@media.example.com:5432/postgres";
    process.env.AUTH_SECRET = "unit-test-secret-value-that-is-long-enough";
    process.env.NEXT_PUBLIC_SITE_URL = "https://supplyhub.example";
  });

  afterEach(() => {
    for (const key of CONTROLLED_KEYS) {
      const value = saved.get(key);
      if (value === undefined) delete process.env[key];
      else envBag[key] = value;
    }
  });

  async function loadVercelEnv(): Promise<ServerEnv["VERCEL_ENV"]> {
    vi.resetModules();
    const { getServerEnv } = await import("@/lib/config/env");
    return getServerEnv().VERCEL_ENV;
  }

  it("passes a valid VERCEL_ENV through to the application", async () => {
    process.env.VERCEL = "1";
    process.env.VERCEL_ENV = "preview";

    expect(await loadVercelEnv()).toBe("preview");
  });

  it("reports no deployment environment off Vercel", async () => {
    expect(await loadVercelEnv()).toBeUndefined();
  });

  it("refuses an unrecognised VERCEL_ENV rather than guessing an environment", async () => {
    process.env.VERCEL = "1";
    process.env.VERCEL_ENV = "stagin";

    await expect(loadVercelEnv()).rejects.toThrow(/VERCEL_ENV/);
  });
});
