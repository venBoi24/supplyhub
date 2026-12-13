import "server-only";

import type { ShipmentStatus } from "@/generated/prisma/enums";

export type ShipmentActor = "SELLER" | "COURIER" | "ADMIN" | "SYSTEM";

export interface TransitionRule {
  from: ShipmentStatus;
  to: ShipmentStatus;
  actors: readonly ShipmentActor[];
  requiresProof?: boolean;
  sellerDeliveryOnly?: boolean;
  storePickupOnly?: boolean;
  retry?: boolean;
}

export const SHIPMENT_TRANSITIONS: readonly TransitionRule[] = [
  { from: "PENDING", to: "READY_FOR_PICKUP", actors: ["SELLER"] },
  { from: "PENDING", to: "CANCELLED", actors: ["ADMIN", "SYSTEM"] },
  { from: "READY_FOR_PICKUP", to: "ASSIGNED", actors: ["ADMIN"] },
  {
    from: "READY_FOR_PICKUP",
    to: "DELIVERED",
    actors: ["SELLER"],
    storePickupOnly: true,
    requiresProof: true,
  },
  { from: "READY_FOR_PICKUP", to: "PICKED_UP", actors: ["SELLER"], sellerDeliveryOnly: true },
  { from: "ASSIGNED", to: "ACCEPTED", actors: ["COURIER"] },
  { from: "ASSIGNED", to: "READY_FOR_PICKUP", actors: ["ADMIN"] },
  { from: "ASSIGNED", to: "CANCELLED", actors: ["ADMIN"] },
  { from: "ACCEPTED", to: "ARRIVED_AT_PICKUP", actors: ["COURIER"] },
  { from: "ACCEPTED", to: "FAILED", actors: ["COURIER"] },
  { from: "ACCEPTED", to: "READY_FOR_PICKUP", actors: ["ADMIN"] },
  // The two-party handover writes this transition only after both confirmations exist
  // (enforced in transitionShipment for SUPPLYHUB_COURIER); the seller may be the second
  // confirmer, hence both actors here.
  { from: "ARRIVED_AT_PICKUP", to: "PICKED_UP", actors: ["COURIER", "SELLER"] },
  { from: "ARRIVED_AT_PICKUP", to: "FAILED", actors: ["COURIER"] },
  { from: "PICKED_UP", to: "IN_TRANSIT", actors: ["COURIER"] },
  { from: "PICKED_UP", to: "IN_TRANSIT", actors: ["SELLER"], sellerDeliveryOnly: true },
  { from: "PICKED_UP", to: "FAILED", actors: ["COURIER"] },
  { from: "IN_TRANSIT", to: "OUT_FOR_DELIVERY", actors: ["COURIER"] },
  { from: "IN_TRANSIT", to: "OUT_FOR_DELIVERY", actors: ["SELLER"], sellerDeliveryOnly: true },
  { from: "IN_TRANSIT", to: "FAILED", actors: ["COURIER"] },
  { from: "OUT_FOR_DELIVERY", to: "ARRIVED_AT_DESTINATION", actors: ["COURIER"] },
  { from: "OUT_FOR_DELIVERY", to: "FAILED", actors: ["COURIER"] },
  // Completion is only reachable from the recorded destination arrival, so the
  // arrival event can never be skipped on the way to DELIVERED.
  { from: "ARRIVED_AT_DESTINATION", to: "DELIVERED", actors: ["COURIER"], requiresProof: true },
  { from: "ARRIVED_AT_DESTINATION", to: "FAILED", actors: ["COURIER"] },
  // Seller-delivered shipments have no courier ceremony: the seller confirms completion.
  {
    from: "OUT_FOR_DELIVERY",
    to: "DELIVERED",
    actors: ["SELLER"],
    sellerDeliveryOnly: true,
    requiresProof: true,
  },
  { from: "FAILED", to: "ASSIGNED", actors: ["ADMIN"], retry: true },
  { from: "FAILED", to: "READY_FOR_PICKUP", actors: ["ADMIN"], retry: true },
  { from: "FAILED", to: "RETURNED", actors: ["ADMIN"] },
  { from: "FAILED", to: "CANCELLED", actors: ["ADMIN"] },
];

const TERMINAL: ReadonlySet<ShipmentStatus> = new Set(["DELIVERED", "RETURNED", "CANCELLED"]);

export function isTerminal(status: ShipmentStatus): boolean {
  return TERMINAL.has(status);
}

export function canTransition(
  from: ShipmentStatus,
  to: ShipmentStatus,
  actor: ShipmentActor,
  context: { isSellerDelivery: boolean; isStorePickup: boolean },
): boolean {
  if (isTerminal(from)) return false;
  if (from === to) return false;

  return SHIPMENT_TRANSITIONS.some((rule) => {
    if (rule.from !== from || rule.to !== to) return false;
    if (!rule.actors.includes(actor)) return false;
    if (rule.sellerDeliveryOnly && !context.isSellerDelivery) return false;
    if (rule.storePickupOnly && !context.isStorePickup) return false;
    return true;
  });
}

export function requiresProof(from: ShipmentStatus, to: ShipmentStatus): boolean {
  return SHIPMENT_TRANSITIONS.some(
    (r) => r.from === from && r.to === to && r.requiresProof === true,
  );
}

export function isRetryTransition(from: ShipmentStatus, to: ShipmentStatus): boolean {
  return SHIPMENT_TRANSITIONS.some((r) => r.from === from && r.to === to && r.retry === true);
}

/** Statuses after the two-party pickup is complete and before completion. */
export const IN_DELIVERY_STATUSES: readonly ShipmentStatus[] = [
  "PICKED_UP",
  "IN_TRANSIT",
  "OUT_FOR_DELIVERY",
  "ARRIVED_AT_DESTINATION",
];
