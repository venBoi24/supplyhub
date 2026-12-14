import type { ShipmentStatus } from "@/generated/prisma/enums";

/**
 * The four things a courier physically does with a parcel, in order, plus the two ways a job ends. This is
 * a reading of the stored `ShipmentStatus` for display only — the transitions themselves stay in
 * `src/server/delivery/transitions.ts`, and nothing here authorizes an action.
 */
export const COURIER_STAGES = [
  { key: "toSeller", labelKey: "delivery.courierApp.stages.toSeller" },
  { key: "handover", labelKey: "delivery.courierApp.stages.handover" },
  { key: "toBuyer", labelKey: "delivery.courierApp.stages.toBuyer" },
  { key: "complete", labelKey: "delivery.courierApp.stages.complete" },
] as const;

export type CourierStageKey = (typeof COURIER_STAGES)[number]["key"];

const STAGE_BY_STATUS: Partial<Record<ShipmentStatus, CourierStageKey>> = {
  ASSIGNED: "toSeller",
  ACCEPTED: "toSeller",
  ARRIVED_AT_PICKUP: "handover",
  PICKED_UP: "toBuyer",
  IN_TRANSIT: "toBuyer",
  OUT_FOR_DELIVERY: "toBuyer",
  ARRIVED_AT_DESTINATION: "complete",
};

export const CLOSED_STATUSES: readonly ShipmentStatus[] = [
  "DELIVERED",
  "FAILED",
  "RETURNED",
  "CANCELLED",
];

export function courierStage(status: ShipmentStatus): CourierStageKey | null {
  return STAGE_BY_STATUS[status] ?? null;
}

export function isClosedDelivery(status: ShipmentStatus): boolean {
  return CLOSED_STATUSES.includes(status);
}

export function isStageComplete(status: ShipmentStatus, key: CourierStageKey): boolean {
  const current = courierStage(status);
  /** A finished or abandoned job is not on the stage path, so no stage is "done" from here. */
  if (!current) return false;
  return indexOfStage(key) < indexOfStage(current);
}

export function indexOfStage(key: CourierStageKey): number {
  return COURIER_STAGES.findIndex((stage) => stage.key === key);
}

/**
 * Which address the courier needs the road to right now: the seller's until the parcel is in the vehicle,
 * the buyer's from pickup to the door.
 */
export function navigationTarget(status: ShipmentStatus): "pickup" | "dropoff" | null {
  const stage = courierStage(status);
  if (!stage) return null;
  return stage === "toSeller" || stage === "handover" ? "pickup" : "dropoff";
}
