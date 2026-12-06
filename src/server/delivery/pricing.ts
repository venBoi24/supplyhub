import "server-only";

import { centsToDecimalString } from "@/features/catalog/money";
import type { DeliveryPricingType } from "@/generated/prisma/enums";

/** Money is exact to 2 decimals; rates and distance carry 6. */
const MONEY_SCALE = 2;
const RATE_SCALE = 6;
const DISTANCE_SCALE = 6;

/** Collapses `rate * distance` from (10^RATE * 10^DISTANCE) down to cents. */
const CHARGE_DIVISOR = 10n ** BigInt(RATE_SCALE + DISTANCE_SCALE - MONEY_SCALE);

/** The largest fee whose conversion back to `Number` is still exact. */
const MAX_QUOTE_CENTS = BigInt(Number.MAX_SAFE_INTEGER);

export interface QuoteInput {
  type: DeliveryPricingType;
  currency: string;
  distanceKm?: number | string;
  zoneBaseFee?: number | string;
  zonePerKmFee?: number | string;
  zoneMinFee?: number | string;
  flatFee?: number | string;
  freeThreshold?: number | string;
  subtotal?: number | string;
}

export interface QuoteResult {
  fee: string; // Decimal as string
  currency: string;
  ruleKey: string;
}

/**
 * Converts a major-unit amount to a scaled integer without binary floating
 * point. `String(0.1 + 0.2)` would smuggle precision loss back in, so callers
 * pass the value as entered and only exact decimal digits are ever multiplied.
 */
function toScaledBigInt(value: number | string, scale: number, field: string): bigint {
  if (typeof value === "number" && !Number.isFinite(value)) {
    throw new Error(`invalid_quote_amount:${field}`);
  }

  const text = typeof value === "number" ? String(value) : value.trim();
  const match = /^(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) {
    throw new Error(`invalid_quote_amount:${field}`);
  }

  const [, whole, fraction = ""] = match;

  // Keep exactly `scale` fraction digits as an integer, then let the first
  // discarded digit decide the round. `padEnd` guarantees that digit exists, so
  // no binary float is ever multiplied.
  const padded = fraction.padEnd(scale + 1, "0");
  const truncated = BigInt(`${whole}${padded.slice(0, scale)}`);

  return Number(padded.charAt(scale)) >= 5 ? truncated + 1n : truncated;
}

/**
 * Multiplies an unscaled per-km rate by distance and rounds the product once,
 * half-up. Rounding the rate first would drift on fractional rates such as 1.005.
 */
function chargeForDistance(rateMicro: bigint, distanceMicro: bigint): bigint {
  const product = rateMicro * distanceMicro;
  const quotient = product / CHARGE_DIVISOR;
  const remainder = product % CHARGE_DIVISOR;

  return remainder * 2n >= CHARGE_DIVISOR ? quotient + 1n : quotient;
}

/**
 * Server-side delivery fee computation. Only FLAT, ZONE, DISTANCE are implemented.
 * WEIGHT is deferred until Product has a numeric weight field.
 * No client-supplied totals are trusted.
 */
export function computeQuote(input: QuoteInput): QuoteResult {
  const { type, currency } = input;
  const cents = (value: number | string | undefined, field: string): bigint =>
    value === undefined ? 0n : toScaledBigInt(value, MONEY_SCALE, field);

  let fee = 0n;

  switch (type) {
    case "FLAT":
      fee = cents(input.flatFee, "flatFee");
      break;
    case "FREE":
      fee = 0n;
      break;
    case "ZONE": {
      const base = cents(input.zoneBaseFee, "zoneBaseFee");
      const rate = toScaledBigInt(input.zonePerKmFee ?? 0, RATE_SCALE, "zonePerKmFee");
      const min = cents(input.zoneMinFee, "zoneMinFee");
      const distance = toScaledBigInt(input.distanceKm ?? 0, DISTANCE_SCALE, "distanceKm");
      fee = base + chargeForDistance(rate, distance);
      if (fee < min) fee = min;
      break;
    }
    case "DISTANCE": {
      const rate = toScaledBigInt(input.zonePerKmFee ?? 0, RATE_SCALE, "zonePerKmFee");
      const min = cents(input.zoneMinFee, "zoneMinFee");
      const distance = toScaledBigInt(input.distanceKm ?? 0, DISTANCE_SCALE, "distanceKm");
      fee = chargeForDistance(rate, distance);
      if (fee < min) fee = min;
      break;
    }
    case "WEIGHT":
      throw new Error("weight_pricing_not_implemented");
    case "SELLER_SPECIFIC":
      fee = cents(input.flatFee, "flatFee");
      break;
  }

  // Free threshold: if subtotal >= threshold, fee is 0 (for FREE-threshold rules).
  if (input.freeThreshold !== undefined && input.subtotal !== undefined) {
    const threshold = cents(input.freeThreshold, "freeThreshold");
    if (cents(input.subtotal, "subtotal") >= threshold) fee = 0n;
  }

  if (fee > MAX_QUOTE_CENTS) throw new Error("quote_overflow");

  return {
    fee: centsToDecimalString(Number(fee)),
    currency,
    ruleKey: `${new Date().toISOString().slice(0, 10)}-${type.toLowerCase()}`,
  };
}

// findApplicableRule is deferred to M5 (requires DeliveryPricingRule model).
// Implement when M5 schema lands.
