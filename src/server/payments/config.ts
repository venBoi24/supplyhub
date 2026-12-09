import "server-only";

import { getServerEnv, type ServerEnv } from "@/lib/config/env";

/**
 * These are the public sandbox credentials published by LynxPay for integration testing.
 * They only reach the provider's simulation environment, and they are offered only to a
 * development machine that configured nothing — a deployment must carry its own pair.
 */
const SANDBOX_DEMO_API_KEY = "lynx_test_sk_demo_public_key_for_testing_only";
const SANDBOX_DEMO_SIGNING_SECRET = "lynx_demo_signing_secret_public";
const DEFAULT_BASE_URL = "https://api.lynxpay.africa";

const LIVE_KEY_PREFIX = "lynx_live_sk_";

export type LynxPayMode = "sandbox" | "live";

export interface LynxPayEnvironment {
  mode: LynxPayMode;
  /**
   * True for any hosted deployment. Missing credentials there are an outage, not a reason to
   * borrow the published demo keys: a real storefront quietly taking simulation money is worse
   * than a deployment that refuses to take payments.
   */
  deployed: boolean;
}

/** The validated fields that together decide which LynxPay credentials are legal. */
type LynxPayEnvInput = Pick<
  ServerEnv,
  | "NODE_ENV"
  | "VERCEL"
  | "VERCEL_ENV"
  | "LYNXPAY_API_KEY"
  | "lynpay_api_key"
  | "LYNXPAY_SIGNING_SECRET"
  | "LYNXPAY_WEBHOOK_SECRET"
  | "lynxpay_webhook_api_key"
  | "LYNXPAY_WEBHOOK_SECRET_PREVIOUS"
  | "LYNXPAY_BASE_URL"
>;

/**
 * Which LynxPay environment this process is allowed to talk to.
 *
 * `NODE_ENV` alone cannot answer this. Vercel builds Preview and Production identically, both with
 * `NODE_ENV=production`, so a preview deployment of the marketplace would otherwise be handed the
 * live credentials and could settle real money against a throwaway URL. `VERCEL_ENV` is the value
 * that separates them, and it is consulted first.
 *
 * When a deployment claims to be Vercel without naming its environment, Production is the answer:
 * a deployment that refuses to take payments is recoverable, one that silently moves customers
 * into a simulation environment is not.
 */
export function resolveLynxPayEnvironment(
  env: Pick<ServerEnv, "NODE_ENV" | "VERCEL" | "VERCEL_ENV">,
): LynxPayEnvironment {
  const deployed = env.VERCEL_ENV !== undefined || env.VERCEL === "1";

  if (env.VERCEL_ENV === "production") {
    return { mode: "live", deployed };
  }

  if (env.VERCEL_ENV === "preview" || env.VERCEL_ENV === "development") {
    return { mode: "sandbox", deployed };
  }

  if (deployed) {
    return { mode: "live", deployed };
  }

  return env.NODE_ENV === "production" ? { mode: "live", deployed } : { mode: "sandbox", deployed };
}

export class PaymentConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PaymentConfigurationError";
  }
}

export interface LynxPayConfig {
  /** Which LynxPay environment these credentials address. */
  mode: LynxPayMode;
  apiKey: string;
  signingSecret: string;
  webhookSecret: string | null;
  webhookSecretPrevious: string | null;
  baseUrl: string;
}

export function buildLynxPayConfig(env: LynxPayEnvInput): LynxPayConfig {
  const { mode, deployed } = resolveLynxPayEnvironment(env);
  const allowDemoCredentials = !deployed && mode === "sandbox";
  const apiKey =
    env.LYNXPAY_API_KEY ??
    env.lynpay_api_key ??
    (allowDemoCredentials ? SANDBOX_DEMO_API_KEY : undefined);
  const signingSecret =
    env.LYNXPAY_SIGNING_SECRET ?? (allowDemoCredentials ? SANDBOX_DEMO_SIGNING_SECRET : undefined);

  if (!apiKey || !signingSecret) {
    throw new PaymentConfigurationError(
      deployed
        ? `LynxPay ${mode} credentials are incomplete. Set LYNXPAY_API_KEY and LYNXPAY_SIGNING_SECRET for this deployment.`
        : "LynxPay is not configured. Set LYNXPAY_API_KEY and LYNXPAY_SIGNING_SECRET.",
    );
  }

  // The prefix is the credential's own declaration of the environment allowed to spend it, so each
  // mode accepts exactly one. A live key in a sandbox deployment moves real money against a
  // simulation checkout; a test key on Production records revenue that will never settle.
  if (mode === "live" && !apiKey.startsWith(LIVE_KEY_PREFIX)) {
    throw new PaymentConfigurationError(
      "LynxPay sandbox keys are disabled on Production deployments. Set a live API key.",
    );
  }

  if (mode === "sandbox" && apiKey.startsWith(LIVE_KEY_PREFIX)) {
    throw new PaymentConfigurationError(
      "LynxPay live keys cannot be used as sandbox credentials. Set this deployment's sandbox API key.",
    );
  }

  return {
    mode,
    apiKey,
    signingSecret,
    // Distinct from `signingSecret` on purpose: one signs this application's outbound requests, the
    // other authenticates the provider's inbound deliveries. Neither may substitute for the other.
    webhookSecret: env.LYNXPAY_WEBHOOK_SECRET ?? env.lynxpay_webhook_api_key ?? null,
    webhookSecretPrevious: env.LYNXPAY_WEBHOOK_SECRET_PREVIOUS ?? null,
    baseUrl: (env.LYNXPAY_BASE_URL ?? DEFAULT_BASE_URL).replace(/\/+$/, ""),
  };
}

export function getLynxPayConfig(): LynxPayConfig {
  return buildLynxPayConfig(getServerEnv());
}

export function isLynxPayWebhookConfigured(): boolean {
  return getLynxPayConfig().webhookSecret !== null;
}
