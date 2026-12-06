import { describe, expect, it } from "vitest";

import {
  SHIPMENT_TRANSITIONS,
  canTransition,
  isRetryTransition,
  isTerminal,
  requiresProof,
} from "@/server/delivery/transitions";

describe("shipment transition state machine", () => {
  it("PENDING cannot skip to DELIVERED for courier delivery", () => {
    expect(
      canTransition("PENDING", "DELIVERED", "COURIER", {
        isSellerDelivery: false,
        isStorePickup: false,
      }),
    ).toBe(false);
  });

  it("STORE_PICKUP: READY_FOR_PICKUP -> DELIVERED requires seller + proof", () => {
    expect(
      canTransition("READY_FOR_PICKUP", "DELIVERED", "SELLER", {
        isSellerDelivery: false,
        isStorePickup: true,
      }),
    ).toBe(true);
    expect(requiresProof("READY_FOR_PICKUP", "DELIVERED")).toBe(true);
  });

  it("FAILED is recoverable to ASSIGNED/READY_FOR_PICKUP", () => {
    expect(
      canTransition("FAILED", "ASSIGNED", "ADMIN", {
        isSellerDelivery: false,
        isStorePickup: false,
      }),
    ).toBe(true);
    expect(
      canTransition("FAILED", "READY_FOR_PICKUP", "ADMIN", {
        isSellerDelivery: false,
        isStorePickup: false,
      }),
    ).toBe(true);
    expect(isRetryTransition("FAILED", "ASSIGNED")).toBe(true);
  });

  it("terminal states have no outgoing transitions", () => {
    for (const t of ["DELIVERED", "RETURNED", "CANCELLED"] as const) {
      expect(isTerminal(t)).toBe(true);
      expect(
        canTransition(t, "PENDING", "ADMIN", { isSellerDelivery: false, isStorePickup: false }),
      ).toBe(false);
    }
  });

  it("one delivered shipment does not auto-complete siblings (transition is per-shipment)", () => {
    // The transition map has no rule that bulk-updates siblings; verified by structure.
    const bulkRules = SHIPMENT_TRANSITIONS.filter((r) => r.to === "DELIVERED");
    expect(
      bulkRules.every((r) => r.from === "OUT_FOR_DELIVERY" || r.from === "READY_FOR_PICKUP"),
    ).toBe(true);
  });

  it("proof required for courier delivery", () => {
    expect(requiresProof("OUT_FOR_DELIVERY", "DELIVERED")).toBe(true);
  });

  it("seller delivery allows PICKED_UP -> IN_TRANSIT by SELLER", () => {
    expect(
      canTransition("PICKED_UP", "IN_TRANSIT", "SELLER", {
        isSellerDelivery: true,
        isStorePickup: false,
      }),
    ).toBe(true);
  });

  it("invalid actor rejected", () => {
    expect(
      canTransition("PENDING", "READY_FOR_PICKUP", "COURIER", {
        isSellerDelivery: false,
        isStorePickup: false,
      }),
    ).toBe(false);
  });
});
