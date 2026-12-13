// @vitest-environment node

import { describe, expect, it } from "vitest";

import {
  haversineKm,
  isLocationFresh,
  pickBestCandidate,
  RADIUS_LADDER_KM,
} from "@/features/delivery/matching-policy";

describe("pickBestCandidate", () => {
  it("returns null when nobody is left", () => {
    expect(pickBestCandidate([])).toBeNull();
  });

  it("picks the nearest located driver", () => {
    expect(
      pickBestCandidate([
        { id: "far", distanceKm: 7.2 },
        { id: "near", distanceKm: 1.1 },
      ]),
    ).toEqual({ candidateId: "near", ringKm: 3 });
  });

  it("never reaches past the smallest ring that still holds someone", () => {
    // The 12 km driver is nearest among these two, but only after the 8 km ring is empty.
    expect(
      pickBestCandidate([
        { id: "twelve", distanceKm: 11.9 },
        { id: "thirty", distanceKm: 30 },
      ]),
    ).toEqual({ candidateId: "twelve", ringKm: 13 });
  });

  it("expands outward ring by ring as nearer drivers are exhausted", () => {
    const rings = RADIUS_LADDER_KM.filter((ring): ring is number => ring !== null);
    rings.forEach((ring) => {
      const result = pickBestCandidate([{ id: `d-${ring}`, distanceKm: ring - 0.5 }]);
      expect(result?.ringKm).toBe(ring);
    });
  });

  it("trails a driver without a usable position behind every located one", () => {
    expect(
      pickBestCandidate([
        { id: "unlocated", distanceKm: null },
        { id: "located", distanceKm: 9.5 },
      ]),
    ).toEqual({ candidateId: "located", ringKm: 13 });
  });

  it("still offers a coverage-only driver when nobody has a position", () => {
    expect(pickBestCandidate([{ id: "area-only", distanceKm: null }])).toEqual({
      candidateId: "area-only",
      ringKm: null,
    });
  });
});

describe("haversineKm", () => {
  it("measures one degree of latitude as about 111 km", () => {
    const km = haversineKm({ latitude: 0, longitude: 0 }, { latitude: 1, longitude: 0 });
    expect(km).toBeGreaterThan(110);
    expect(km).toBeLessThan(112);
  });

  it("is zero for the same point", () => {
    expect(
      haversineKm({ latitude: -6.8, longitude: 39.2 }, { latitude: -6.8, longitude: 39.2 }),
    ).toBe(0);
  });
});

describe("isLocationFresh", () => {
  const now = new Date("2026-12-13T10:00:00.000Z");

  it("accepts a recent position", () => {
    expect(isLocationFresh(new Date("2026-12-13T09:45:00.000Z"), now)).toBe(true);
  });

  it("rejects a stale or missing position", () => {
    expect(isLocationFresh(new Date("2026-12-13T09:00:00.000Z"), now)).toBe(false);
    expect(isLocationFresh(null, now)).toBe(false);
  });
});
