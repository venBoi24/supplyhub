import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

import { cookies } from "next/headers";

import { safeNextPath } from "@/lib/security/safe-redirect";
import { getServerEnv } from "@/lib/config/env";

/**
 * The account type chosen on /sign-up has to survive a redirect through Google, which
 * the application does not control. A query parameter would be editable by anyone, and
 * an attacker who could pick the role could point a fresh account at the studio or the
 * courier flow. So the choice travels in a signed, short-lived, http-only cookie.
 *
 * It is a routing hint only: the stored `User.role` stays CUSTOMER, exactly as in the
 * password flow, because a studio or a courier account still requires an application
 * that an administrator reviews.
 */
export const SIGN_UP_INTENT_COOKIE = "supplyhub_signup_intent";
export const SIGN_UP_INTENT_MAX_AGE_SECONDS = 10 * 60;

const SIGNATURE_PREFIX = "v1";
const INTENT_ROLES = ["BUYER", "SELLER", "COURIER"] as const;

export type SignUpIntentRole = (typeof INTENT_ROLES)[number];

export interface SignUpIntent {
  role?: SignUpIntentRole;
  next?: string;
  issuedAt: number;
}

function sign(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload, "utf8").digest("base64url");
}

function buffersEqual(left: string, right: string): boolean {
  const a = Buffer.from(left, "utf8");
  const b = Buffer.from(right, "utf8");

  return a.length === b.length && timingSafeEqual(a, b);
}

export function serializeSignUpIntent(
  intent: { role?: string | null; next?: string | null },
  now = Date.now(),
): string {
  const role = INTENT_ROLES.find((candidate) => candidate === intent.role);
  const next = intent.next ? safeNextPath(intent.next, "") : "";

  const payload = Buffer.from(
    JSON.stringify({ role: role ?? null, next: next || null, iat: now }),
    "utf8",
  ).toString("base64url");

  return `${SIGNATURE_PREFIX}.${payload}.${sign(payload, getServerEnv().AUTH_SECRET)}`;
}

/**
 * Returns null for a missing, tampered, malformed, stale or over-aged cookie rather than
 * throwing: an unusable intent must degrade to "no role chosen", never break sign-in.
 */
export function parseSignUpIntent(raw: string | null | undefined, now = Date.now()): SignUpIntent | null {
  if (!raw || raw.length > 1024) {
    return null;
  }

  const [version, payload, signature] = raw.split(".");

  if (version !== SIGNATURE_PREFIX || !payload || !signature) {
    return null;
  }

  if (!buffersEqual(signature, sign(payload, getServerEnv().AUTH_SECRET))) {
    return null;
  }

  let decoded: unknown;

  try {
    decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return null;
  }

  if (typeof decoded !== "object" || decoded === null) {
    return null;
  }

  const value = decoded as { role?: unknown; next?: unknown; iat?: unknown };

  if (typeof value.iat !== "number" || now - value.iat > SIGN_UP_INTENT_MAX_AGE_SECONDS * 1000) {
    return null;
  }

  const role = INTENT_ROLES.find((candidate) => candidate === value.role);
  const next = typeof value.next === "string" ? safeNextPath(value.next, "") : "";

  return { role, next: next || undefined, issuedAt: value.iat };
}

export async function writeSignUpIntentCookie(
  intent: { role?: string | null; next?: string | null },
): Promise<void> {
  const store = await cookies();

  store.set(SIGN_UP_INTENT_COOKIE, serializeSignUpIntent(intent), {
    httpOnly: true,
    sameSite: "lax",
    secure: getServerEnv().NODE_ENV === "production",
    path: "/",
    maxAge: SIGN_UP_INTENT_MAX_AGE_SECONDS,
  });
}

/** Reads the intent once and removes it, so a stale hint cannot outlive its round trip. */
export async function readSignUpIntent(): Promise<SignUpIntent | null> {
  const store = await cookies();
  const intent = parseSignUpIntent(store.get(SIGN_UP_INTENT_COOKIE)?.value);

  if (intent) {
    store.delete(SIGN_UP_INTENT_COOKIE);
  }

  return intent;
}
