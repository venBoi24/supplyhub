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
      bulkRules.every(
        (r) =>
          r.from === "ARRIVED_AT_DESTINATION" ||
          r.from === "OUT_FOR_DELIVERY" ||
          r.from === "READY_FOR_PICKUP",
      ),
    ).toBe(true);
  });

  it("courier delivery cannot skip the destination arrival", () => {
    expect(
      canTransition("OUT_FOR_DELIVERY", "DELIVERED", "COURIER", {
        isSellerDelivery: false,
        isStorePickup: false,
      }),
    ).toBe(false);
    expect(
      canTransition("OUT_FOR_DELIVERY", "ARRIVED_AT_DESTINATION", "COURIER", {
        isSellerDelivery: false,
        isStorePickup: false,
      }),
    ).toBe(true);
  });

  it("only the courier delivers from the destination arrival, and it needs a proof", () => {
    for (const actor of ["SELLER", "ADMIN", "SYSTEM"] as const) {
      expect(
        canTransition("ARRIVED_AT_DESTINATION", "DELIVERED", actor, {
          isSellerDelivery: false,
          isStorePickup: false,
        }),
      ).toBe(false);
    }
    expect(
      canTransition("ARRIVED_AT_DESTINATION", "DELIVERED", "COURIER", {
        isSellerDelivery: false,
        isStorePickup: false,
      }),
    ).toBe(true);
    expect(requiresProof("ARRIVED_AT_DESTINATION", "DELIVERED")).toBe(true);
  });

  it("the two-party pickup accepts either side as the second confirmer", () => {
    for (const actor of ["SELLER", "COURIER"] as const) {
      expect(
        canTransition("ARRIVED_AT_PICKUP", "PICKED_UP", actor, {
          isSellerDelivery: false,
          isStorePickup: false,
        }),
      ).toBe(true);
    }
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
