import { describe, expect, it } from "vitest";

import {
  buyerVehicle,
  courierLastKnownPosition,
  shipmentMapPoints,
  toCoordinate,
  vehicleLabel,
  vehiclePlate,
  type BuyerVehicleSummary,
} from "@/features/delivery/shipment-location";
import { availabilityTone } from "@/features/delivery/status";

/** Prisma surfaces `numeric` columns as Decimal objects; mimic the string round-trip. */
const decimal = (value: string) => ({ toString: () => value });

const none = {
  pickupLatitude: null,
  pickupLongitude: null,
  dropoffLatitude: null,
  dropoffLongitude: null,
  courier: null,
};

describe("toCoordinate", () => {
  it("converts stored decimals into finite degrees", () => {
    expect(toCoordinate(decimal("-6.7924000"), decimal("39.2083000"))).toEqual({
      latitude: -6.7924,
      longitude: 39.2083,
    });
  });

  it("accepts plain numbers and strings", () => {
    expect(toCoordinate(-6.8, "39.2")).toEqual({ latitude: -6.8, longitude: 39.2 });
  });

  it("treats blank, unparseable and out-of-range values as missing", () => {
    expect(toCoordinate(null, decimal("39.2"))).toBeNull();
    expect(toCoordinate(decimal(""), decimal("39.2"))).toBeNull();
    expect(toCoordinate(decimal("   "), decimal("39.2"))).toBeNull();
    expect(toCoordinate(decimal("not-a-number"), decimal("39.2"))).toBeNull();
    expect(toCoordinate(decimal("123.4"), decimal("39.2"))).toBeNull();
    expect(toCoordinate(decimal("-6.79"), decimal("199.5"))).toBeNull();
  });
});

describe("courierLastKnownPosition", () => {
  it("returns nothing while the courier has not shared their location", () => {
    expect(
      courierLastKnownPosition({
        locationConsentAt: null,
        lastLatitude: decimal("-6.79"),
        lastLongitude: decimal("39.20"),
        lastLocationAt: new Date("2026-12-01T10:00:00.000Z"),
      }),
    ).toBeNull();
  });

  it("returns nothing when there is no stored fix", () => {
    expect(
      courierLastKnownPosition({
        locationConsentAt: new Date("2026-12-01T09:00:00.000Z"),
        lastLatitude: null,
        lastLongitude: null,
        lastLocationAt: null,
      }),
    ).toBeNull();
  });

  it("keeps the observed time next to a consented position", () => {
    expect(
      courierLastKnownPosition({
        locationConsentAt: new Date("2026-12-01T09:00:00.000Z"),
        lastLatitude: decimal("-6.7900000"),
        lastLongitude: decimal("39.2100000"),
        lastLocationAt: new Date("2026-12-01T10:00:00.000Z"),
      }),
    ).toEqual({
      latitude: -6.79,
      longitude: 39.21,
      observedAt: new Date("2026-12-01T10:00:00.000Z"),
    });
  });

  it("returns nothing when the assignment has no courier at all", () => {
    expect(courierLastKnownPosition(null)).toBeNull();
  });
});

describe("shipmentMapPoints", () => {
  it("returns no points when the shipment carries no coordinates", () => {
    expect(shipmentMapPoints(none)).toEqual([]);
  });

  it("keeps only the endpoints that were actually saved", () => {
    const points = shipmentMapPoints({
      ...none,
      pickupLatitude: decimal("-6.7924000"),
      pickupLongitude: decimal("39.2083000"),
    });

    expect(points).toEqual([
      { id: "pickup", latitude: -6.7924, longitude: 39.2083, observedAt: null },
    ]);
  });

  it("orders pickup, drop-off then the courier and dates the courier sighting", () => {
    const points = shipmentMapPoints({
      pickupLatitude: decimal("-6.8000000"),
      pickupLongitude: decimal("39.2000000"),
      dropoffLatitude: decimal("-6.8500000"),
      dropoffLongitude: decimal("39.2500000"),
      courier: {
        locationConsentAt: new Date("2026-12-01T09:00:00.000Z"),
        lastLatitude: decimal("-6.8200000"),
        lastLongitude: decimal("39.2300000"),
        lastLocationAt: new Date("2026-12-01T11:15:00.000Z"),
      },
    });

    expect(points.map((point) => point.id)).toEqual(["pickup", "dropoff", "courier"]);
    expect(points[2]?.observedAt?.toISOString()).toBe("2026-12-01T11:15:00.000Z");
    expect(points[0]?.observedAt).toBeNull();
  });

  it("drops a courier marker when consent is missing even if endpoints exist", () => {
    const points = shipmentMapPoints({
      pickupLatitude: decimal("-6.8000000"),
      pickupLongitude: decimal("39.2000000"),
      dropoffLatitude: decimal("-6.8500000"),
      dropoffLongitude: decimal("39.2500000"),
      courier: {
        locationConsentAt: null,
        lastLatitude: decimal("-6.8200000"),
        lastLongitude: decimal("39.2300000"),
        lastLocationAt: null,
      },
    });

    expect(points.map((point) => point.id)).toEqual(["pickup", "dropoff"]);
  });
});

describe("vehicle selection", () => {
  const bike: BuyerVehicleSummary = {
    type: "MOTORCYCLE",
    make: "Suzuki",
    model: "Address",
    plateNumber: "T 123 ABC",
    countryCode: "TZ",
  };
  const van: BuyerVehicleSummary = {
    type: "VAN",
    make: null,
    model: null,
    plateNumber: "  ",
    countryCode: "TZ",
  };

  it("prefers the vehicle stamped on the shipment", () => {
    expect(buyerVehicle(bike, van)).toBe(bike);
  });

  it("falls back to the courier's own active vehicle", () => {
    expect(buyerVehicle(null, van)).toBe(van);
  });

  it("returns null when neither record has a vehicle", () => {
    expect(buyerVehicle(undefined, undefined)).toBeNull();
  });

  it("builds a make and model line from the parts that exist", () => {
    expect(vehicleLabel(bike)).toBe("Suzuki Address");
    expect(vehicleLabel(van)).toBe("");
  });

  it("treats a blank plate as no plate", () => {
    expect(vehiclePlate(bike)).toBe("T 123 ABC");
    expect(vehiclePlate(van)).toBeNull();
  });
});

describe("availabilityTone", () => {
  it("separates online, busy and offline couriers", () => {
    expect(availabilityTone("ONLINE")).toBe("success");
    expect(availabilityTone("ON_DELIVERY")).toBe("accent");
    expect(availabilityTone("OFFLINE")).toBe("neutral");
  });
});
