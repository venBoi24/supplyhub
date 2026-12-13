import { createHash, randomBytes } from "node:crypto";

import type { AccountTokenPurpose } from "@/generated/prisma/enums";

const TOKEN_BYTES = 32;

export function createAccountToken(): { token: string; tokenHash: string } {
  const token = randomBytes(TOKEN_BYTES).toString("base64url");
  return { token, tokenHash: hashAccountToken(token) };
}

export function hashAccountToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/**
 * How long each kind of token stays redeemable.
 *
 * A handoff link is the shortest-lived one because it exists only to move a seller from a desk to
 * the phone lying next to it: ten minutes is generous for walking across a room, and a link nobody
 * scanned is dead on its own rather than waiting an hour to expire.
 */
export const ACCOUNT_TOKEN_LIFETIME_MS: Record<AccountTokenPurpose, number> = {
  EMAIL_VERIFICATION: 24 * 60 * 60 * 1000,
  PASSWORD_RESET: 60 * 60 * 1000,
  VERIFICATION_HANDOFF: 10 * 60 * 1000,
  // Three days: the driver did not choose to be here, and a link that dies
  // overnight would leave the seller with an account nobody can open.
  DRIVER_ACTIVATION: 72 * 60 * 60 * 1000,
};

export function accountTokenExpiry(purpose: AccountTokenPurpose, now = new Date()): Date {
  return new Date(now.getTime() + ACCOUNT_TOKEN_LIFETIME_MS[purpose]);
}
