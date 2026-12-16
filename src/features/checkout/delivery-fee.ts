/**
 * The delivery fee rule, in one place.
 *
 * The order is priced by the server, and the buyer sees an estimate before that happens. When the estimate
 * carried its own copy of the rate and the minimum, an operator changing `DELIVERY_RATE_PER_KM_CENTS` moved
 * the charged fee away from the quoted one, and the buyer saw a number at checkout the order never matched.
 * Everything below is pure and free of `process.env` so the same function answers the server that places the
 * order and the client that previews it.
 */
export interface DeliveryFeeRules {
  ratePerKmCents: number;
  minimumFeeCents: number;
}

/** Used when the deployment sets neither variable; the same figures the fee has always charged. */
export const DEFAULT_DELIVERY_RATE_PER_KM_CENTS = 20000;
export const DEFAULT_DELIVERY_MINIMUM_FEE_CENTS = 50000;

/**
 * A leg is never cheaper than the minimum, and the per-kilometre figure is rounded to whole cents.
 * A negative rule would hand the buyer money back on every delivery, so both bounds are clamped to zero.
 */
export function resolveDeliveryFeeRules(raw: {
  ratePerKmCents?: string | undefined;
  minimumFeeCents?: string | undefined;
}): DeliveryFeeRules {
  const rate = Number(raw.ratePerKmCents ?? DEFAULT_DELIVERY_RATE_PER_KM_CENTS);
  const minimum = Number(raw.minimumFeeCents ?? DEFAULT_DELIVERY_MINIMUM_FEE_CENTS);

  return {
    ratePerKmCents: Number.isFinite(rate) ? Math.max(0, rate) : DEFAULT_DELIVERY_RATE_PER_KM_CENTS,
    minimumFeeCents: Number.isFinite(minimum)
      ? Math.max(0, minimum)
      : DEFAULT_DELIVERY_MINIMUM_FEE_CENTS,
  };
}

export function haversineKm(
  latitude1: number,
  longitude1: number,
  latitude2: number,
  longitude2: number,
): number {
  const earthRadiusKm = 6371;
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const deltaLatitude = toRadians(latitude2 - latitude1);
  const deltaLongitude = toRadians(longitude2 - longitude1);
  const a =
    Math.sin(deltaLatitude / 2) ** 2 +
    Math.cos(toRadians(latitude1)) *
      Math.cos(toRadians(latitude2)) *
      Math.sin(deltaLongitude / 2) ** 2;

  return 2 * earthRadiusKm * Math.asin(Math.sqrt(a));
}

export function legFeeCents(distanceKm: number, rules: DeliveryFeeRules): number {
  return Math.max(rules.minimumFeeCents, Math.round(distanceKm * rules.ratePerKmCents));
}

export interface QuotableVendor {
  latitude: number | null;
  longitude: number | null;
}

/**
 * `available` is the discriminator: an unreachable studio has neither a distance nor a fee to show, and a
 * caller that has proved the leg is available gets a number without a null check.
 */
export type VendorDeliveryQuote<T> =
  | (T & { available: true; distanceKm: number; feeCents: number })
  | (T & { available: false; distanceKm: null; feeCents: null });

/**
 * One leg per studio, from the buyer's point. A studio with no saved coordinates cannot be quoted, which is
 * the same refusal the order applies later: the preview must not promise a delivery the server will reject.
 */
export function quoteVendorDelivery<T extends QuotableVendor>(
  vendors: readonly T[],
  point: { latitude: number; longitude: number } | null,
  rules: DeliveryFeeRules,
): VendorDeliveryQuote<T>[] {
  if (!point) {
    return [];
  }

  return vendors.map((vendor) => {
    if (vendor.latitude === null || vendor.longitude === null) {
      return { ...vendor, available: false as const, distanceKm: null, feeCents: null };
    }

    const distanceKm = haversineKm(
      point.latitude,
      point.longitude,
      vendor.latitude,
      vendor.longitude,
    );

    return {
      ...vendor,
      available: true as const,
      distanceKm,
      feeCents: legFeeCents(distanceKm, rules),
    };
  });
}
