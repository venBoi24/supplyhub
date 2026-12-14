import type { ShipmentStatus } from "@/generated/prisma/enums";

/**
 * How a courier's shipment list is read. The five groups are the states the backend actually stores —
 * nothing here invents a stage, and `PENDING` / `READY_FOR_PICKUP` never reach a courier because an
 * assignment has to be accepted first.
 */
export const AWAITING_PICKUP_STATUSES: readonly ShipmentStatus[] = [
  "ASSIGNED",
  "ACCEPTED",
  "ARRIVED_AT_PICKUP",
];

export const IN_PROGRESS_STATUSES: readonly ShipmentStatus[] = [
  "PICKED_UP",
  "IN_TRANSIT",
  "OUT_FOR_DELIVERY",
  "ARRIVED_AT_DESTINATION",
];

export const COMPLETED_STATUSES: readonly ShipmentStatus[] = ["DELIVERED"];

export const UNSUCCESSFUL_STATUSES: readonly ShipmentStatus[] = ["FAILED", "RETURNED", "CANCELLED"];

export const ACTIVE_STATUSES: readonly ShipmentStatus[] = [
  ...AWAITING_PICKUP_STATUSES,
  ...IN_PROGRESS_STATUSES,
];

export const TERMINAL_STATUSES: readonly ShipmentStatus[] = [
  ...COMPLETED_STATUSES,
  ...UNSUCCESSFUL_STATUSES,
];

export type CourierDeliveryTab =
  "active" | "pickup" | "progress" | "completed" | "issues" | "history";

export const COURIER_DELIVERY_TABS: readonly CourierDeliveryTab[] = [
  "active",
  "pickup",
  "progress",
  "completed",
  "issues",
  "history",
];

export function normalizeCourierDeliveryTab(
  value: string | string[] | undefined,
): CourierDeliveryTab {
  const raw = Array.isArray(value) ? value[0] : value;
  return COURIER_DELIVERY_TABS.includes(raw as CourierDeliveryTab)
    ? (raw as CourierDeliveryTab)
    : "active";
}

/**
 * Queue order: a parcel standing at the seller or at the buyer's door is waiting on the courier this
 * minute, so it leads. Statuses that are not part of the live queue sort last rather than disappearing.
 */
const QUEUE_PRIORITY: Partial<Record<ShipmentStatus, number>> = {
  ARRIVED_AT_DESTINATION: 0,
  ARRIVED_AT_PICKUP: 1,
  OUT_FOR_DELIVERY: 2,
  PICKED_UP: 3,
  IN_TRANSIT: 4,
  ACCEPTED: 5,
  ASSIGNED: 6,
};

export function courierQueueRank(status: ShipmentStatus): number {
  return QUEUE_PRIORITY[status] ?? 9;
}

/**
 * The stored groups (newest activity first) plus the queue order for the active tab. Pure so the split
 * between the tabs can be pinned without a database.
 */
export function groupCourierShipments<T extends { status: ShipmentStatus; updatedAt: Date }>(
  shipments: readonly T[],
) {
  const byRecent = (a: T, b: T) => b.updatedAt.getTime() - a.updatedAt.getTime();
  const awaitingPickup = shipments
    .filter((shipment) => AWAITING_PICKUP_STATUSES.includes(shipment.status))
    .sort(byRecent);
  const inProgress = shipments
    .filter((shipment) => IN_PROGRESS_STATUSES.includes(shipment.status))
    .sort(byRecent);
  const completed = shipments
    .filter((shipment) => COMPLETED_STATUSES.includes(shipment.status))
    .sort(byRecent);
  const issues = shipments
    .filter((shipment) => UNSUCCESSFUL_STATUSES.includes(shipment.status))
    .sort(byRecent);
  const queue = [...awaitingPickup, ...inProgress].sort(
    (a, b) => courierQueueRank(a.status) - courierQueueRank(b.status) || byRecent(a, b),
  );
  const history = shipments.filter((shipment) => TERMINAL_STATUSES.includes(shipment.status));

  return { awaitingPickup, inProgress, completed, issues, queue, history };
}
