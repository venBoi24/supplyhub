import { describe, expect, it } from "vitest";

import { isWithinServiceArea } from "@/server/delivery/assignments";

describe("delivery service-area matching", () => {
  it("matches same region and district", () => {
    expect(
      isWithinServiceArea(
        { region: "Dar es Salaam", district: "Kinondoni" },
        { region: "Dar es Salaam", district: "Kinondoni" },
      ),
    ).toBe(true);
  });

  it("rejects different region", () => {
    expect(
      isWithinServiceArea(
        { region: "Dar es Salaam", district: "Kinondoni" },
        { region: "Arusha", district: "Kinondoni" },
      ),
    ).toBe(false);
  });

  it("rejects different district when both specified", () => {
    expect(
      isWithinServiceArea(
        { region: "Dar es Salaam", district: "Kinondoni" },
        { region: "Dar es Salaam", district: "Ilala" },
      ),
    ).toBe(false);
  });

  it("allows any district when courier district is empty", () => {
    expect(
      isWithinServiceArea(
        { region: "Dar es Salaam", district: "" },
        { region: "Dar es Salaam", district: "Ilala" },
      ),
    ).toBe(true);
  });

  it("allows any district when dropoff district is null", () => {
    expect(
      isWithinServiceArea(
        { region: "Dar es Salaam", district: "Kinondoni" },
        { region: "Dar es Salaam", district: null },
      ),
    ).toBe(true);
  });

  it("case-insensitive", () => {
    expect(
      isWithinServiceArea(
        { region: "DAR ES SALAAM", district: "Kinondoni" },
        { region: "dar es salaam", district: "kinondoni" },
      ),
    ).toBe(true);
  });
});

describe("pricing quote", () => {
  it("FLAT returns flat fee", async () => {
    const { computeQuote } = await import("@/server/delivery/pricing");
    expect(computeQuote({ type: "FLAT", currency: "TZS", flatFee: 5000 }).fee).toBe("5000.00");
  });

  it("ZONE computes base + perKm * distance, clamped to min", async () => {
    const { computeQuote } = await import("@/server/delivery/pricing");
    const r = computeQuote({
      type: "ZONE",
      currency: "TZS",
      zoneBaseFee: 2000,
      zonePerKmFee: 500,
      zoneMinFee: 3000,
      distanceKm: 4,
    });
    expect(r.fee).toBe("4000.00");
  });

  it("DISTANCE clamps to min", async () => {
    const { computeQuote } = await import("@/server/delivery/pricing");
    const r = computeQuote({
      type: "DISTANCE",
      currency: "TZS",
      zonePerKmFee: 100,
      zoneMinFee: 1500,
      distanceKm: 5,
    });
    expect(r.fee).toBe("1500.00");
  });

  it("FREE threshold zeroes fee when subtotal >= threshold", async () => {
    const { computeQuote } = await import("@/server/delivery/pricing");
    const r = computeQuote({
      type: "FLAT",
      currency: "TZS",
      flatFee: 3000,
      freeThreshold: 10000,
      subtotal: 15000,
    });
    expect(r.fee).toBe("0.00");
  });

  it("WEIGHT throws (deferred)", async () => {
    const { computeQuote } = await import("@/server/delivery/pricing");
    expect(() => computeQuote({ type: "WEIGHT", currency: "TZS" })).toThrow(
      "weight_pricing_not_implemented",
    );
  });
});

describe("delivery pricing precision", () => {
  async function quote(input: Record<string, unknown>) {
    const { computeQuote } = await import("@/server/delivery/pricing");
    return computeQuote(input as never).fee;
  }

  it("keeps a fractional rate exact instead of pre-rounding it to cents", async () => {
    // 1.005 * 3 = 3.015 -> half-up 3.02. Rounding the rate to 1.01 first gives 3.03.
    expect(await quote({ type: "ZONE", currency: "TZS", zonePerKmFee: 1.005, distanceKm: 3 })).toBe(
      "3.02",
    );
  });

  it("adds binary-float hostile amounts without a residue", async () => {
    // 0.1 + 0.2 is 0.30000000000000004 in floating point.
    expect(
      await quote({
        type: "ZONE",
        currency: "TZS",
        zoneBaseFee: 0.1,
        zonePerKmFee: 0.2,
        distanceKm: 1,
      }),
    ).toBe("0.30");
  });

  it.each([
    ["0.005", "0.01"],
    ["0.004", "0.00"],
    ["0.015", "0.02"],
    ["0.014", "0.01"],
  ])("rounds a half-cent product half-up: rate %s/km for 1km", async (rate, expected) => {
    expect(
      await quote({ type: "DISTANCE", currency: "TZS", zonePerKmFee: rate, distanceKm: 1 }),
    ).toBe(expected);
  });

  it("scales a fractional distance exactly", async () => {
    expect(
      await quote({ type: "DISTANCE", currency: "TZS", zonePerKmFee: 100, distanceKm: 2.5 }),
    ).toBe("250.00");
    expect(
      await quote({ type: "DISTANCE", currency: "TZS", zonePerKmFee: 33.333333, distanceKm: 3 }),
    ).toBe("100.00");
  });

  it("accepts amounts as strings and preserves the entered cents", async () => {
    expect(await quote({ type: "FLAT", currency: "TZS", flatFee: "68.5" })).toBe("68.50");
    expect(await quote({ type: "FLAT", currency: "TZS", flatFee: "68.50" })).toBe("68.50");
    expect(await quote({ type: "FLAT", currency: "TZS", flatFee: "0" })).toBe("0.00");
  });

  it("returns zero for absent and explicitly zero amounts", async () => {
    expect(await quote({ type: "FLAT", currency: "TZS" })).toBe("0.00");
    expect(await quote({ type: "FREE", currency: "TZS", flatFee: 500 })).toBe("0.00");
    expect(await quote({ type: "ZONE", currency: "TZS" })).toBe("0.00");
    expect(await quote({ type: "DISTANCE", currency: "TZS", zonePerKmFee: 100 })).toBe("0.00");
    expect(
      await quote({
        type: "ZONE",
        currency: "TZS",
        zoneBaseFee: 0,
        zonePerKmFee: 0,
        zoneMinFee: 0,
        distanceKm: 12.75,
      }),
    ).toBe("0.00");
  });

  it("clamps to the minimum fee using exact comparison, including over a zero distance", async () => {
    expect(
      await quote({
        type: "ZONE",
        currency: "TZS",
        zoneBaseFee: 0,
        zonePerKmFee: 500,
        zoneMinFee: 3000,
        distanceKm: 0,
      }),
    ).toBe("3000.00");
    expect(
      await quote({
        type: "DISTANCE",
        currency: "TZS",
        zonePerKmFee: 1500,
        zoneMinFee: 1500,
        distanceKm: 1,
      }),
    ).toBe("1500.00");
  });

  it("treats the free threshold as inclusive at exactly one cent below", async () => {
    const base = { type: "FLAT", currency: "TZS", flatFee: 3000, freeThreshold: 10000 };
    expect(await quote({ ...base, subtotal: 9999.99 })).toBe("3000.00");
    expect(await quote({ ...base, subtotal: 10000 })).toBe("0.00");
    expect(await quote({ ...base, subtotal: 10000.01 })).toBe("0.00");
  });

  it("handles the largest accepted amounts without losing digits", async () => {
    expect(await quote({ type: "FLAT", currency: "TZS", flatFee: 99_999_999 })).toBe("99999999.00");
    // 99,999,999 base + 99,999,999/km over 100,000 km: a 14-digit fee, digit-exact.
    expect(
      await quote({
        type: "ZONE",
        currency: "TZS",
        zoneBaseFee: 99_999_999,
        zonePerKmFee: 99_999_999,
        distanceKm: 100_000,
      }),
    ).toBe("10000099899999.00");
  });

  it("refuses a fee too large to hand back as a Number", async () => {
    await expect(
      quote({ type: "ZONE", currency: "TZS", zonePerKmFee: "99999999", distanceKm: "99999999" }),
    ).rejects.toThrow("quote_overflow");
  });

  it.each(["-5", "abc", "", "1.2.3"])(
    "rejects the unusable amount %s before producing a fee",
    async (flatFee) => {
      await expect(quote({ type: "FLAT", currency: "TZS", flatFee })).rejects.toThrow(
        "invalid_quote_amount:flatFee",
      );
    },
  );

  it("rejects a non-finite number", async () => {
    await expect(quote({ type: "FLAT", currency: "TZS", flatFee: Number.NaN })).rejects.toThrow(
      "invalid_quote_amount:flatFee",
    );
  });
});
