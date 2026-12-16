// @vitest-environment node

import { describe, expect, it } from "vitest";

import {
  DEFAULT_DELIVERY_MINIMUM_FEE_CENTS,
  DEFAULT_DELIVERY_RATE_PER_KM_CENTS,
  haversineKm,
  legFeeCents,
  quoteVendorDelivery,
  resolveDeliveryFeeRules,
} from "@/features/checkout/delivery-fee";

const rules = (ratePerKmCents: number, minimumFeeCents: number) => ({
  ratePerKmCents,
  minimumFeeCents,
});

describe("delivery fee rules", () => {
  it("falls back to the figures the fee has always charged", () => {
    expect(resolveDeliveryFeeRules({})).toEqual(
      rules(DEFAULT_DELIVERY_RATE_PER_KM_CENTS, DEFAULT_DELIVERY_MINIMUM_FEE_CENTS),
    );
  });

  it("honours a configured rate, including a deliberate zero", () => {
    // The checkout fee test pins a deployment that charges no per-kilometre rate at all. A falsy check
    // would quietly replace that with the default and price every order differently.
    expect(resolveDeliveryFeeRules({ ratePerKmCents: "0", minimumFeeCents: "50000" })).toEqual(
      rules(0, 50000),
    );
  });

  it("ignores garbage and clamps a negative bound instead of paying the buyer", () => {
    expect(resolveDeliveryFeeRules({ ratePerKmCents: "soon", minimumFeeCents: "-100" })).toEqual(
      rules(DEFAULT_DELIVERY_RATE_PER_KM_CENTS, 0),
    );
  });

  it("never prices a leg below the minimum, and rounds a long one to whole cents", () => {
    expect(legFeeCents(0.4, rules(20000, 50000))).toBe(50000);
    expect(legFeeCents(10, rules(20000, 50000))).toBe(200000);
    expect(legFeeCents(1.234, rules(1000, 0))).toBe(1234);
  });
});

describe("quoteVendorDelivery", () => {
  const buyer = { latitude: -6.7924, longitude: 39.2083 };

  it("quotes nothing before the buyer's position is known", () => {
    expect(
      quoteVendorDelivery([{ id: "v1", latitude: 0, longitude: 0 }], null, rules(0, 50000)),
    ).toEqual([]);
  });

  it("refuses a studio with no saved location rather than promising a leg it cannot price", () => {
    const [quote] = quoteVendorDelivery(
      [{ id: "v1", latitude: null, longitude: null }],
      buyer,
      rules(0, 50000),
    );

    expect(quote?.available).toBe(false);
    if (quote && !quote.available) {
      expect(quote.distanceKm).toBeNull();
      expect(quote.feeCents).toBeNull();
    }
  });

  it("matches the server's charged fee for the same cart, metre for metre", () => {
    // Two studios at the coordinates `checkout-delivery-fee.test.ts` places its cart, priced with the same
    // override that test sets in the environment. The order records `shippingTotal` 1000.00 — one minimum
    // per vendor — so the preview has to arrive at the same 100000 cents from the same function.
    const quotes = quoteVendorDelivery(
      [
        { id: "carafe", latitude: 0, longitude: 0 },
        { id: "throw", latitude: 0.1, longitude: 0.1 },
      ],
      buyer,
      rules(0, 50000),
    );

    expect(quotes.map((quote) => quote.available)).toEqual([true, true]);
    const totalCents = quotes.reduce((sum, quote) => sum + (quote.feeCents ?? 0), 0);
    expect(totalCents).toBe(100000);
    expect(totalCents / 100).toBe(1000);
  });

  it("charges the per-kilometre rate once the leg outgrows the minimum", () => {
    // A studio a short drive away and one across the country, both priced by the same call the checkout
    // preview and the order placement share.
    const quotes = quoteVendorDelivery(
      [
        { id: "near", latitude: -6.8, longitude: 39.3 },
        { id: "far", latitude: 0, longitude: 0 },
      ],
      buyer,
      rules(20000, 50000),
    );
    const near = quotes[0];
    const far = quotes[1];

    if (!near?.available || !far?.available) {
      throw new Error("both studios carry coordinates, so both must be quotable");
    }

    const distance = haversineKm(buyer.latitude, buyer.longitude, -6.8, 39.3);
    expect(near.feeCents).toBe(legFeeCents(distance, rules(20000, 50000)));
    expect(near.feeCents).toBeGreaterThan(50000);
    expect(far.feeCents).toBeGreaterThan(near.feeCents);
  });

  it("holds a leg inside the studio to the minimum fee", () => {
    const [same] = quoteVendorDelivery(
      [{ id: "v", latitude: buyer.latitude, longitude: buyer.longitude }],
      buyer,
      rules(20000, 50000),
    );

    expect(same?.available && same.feeCents).toBe(50000);
  });
});
