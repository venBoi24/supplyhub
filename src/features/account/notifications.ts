import "server-only";

import { ORDER_NUMBER_PATTERN } from "@/features/checkout/order-number";
import { getDatabase } from "@/server/db/client";

const notificationSelect = {
  id: true,
  type: true,
  titleKey: true,
  bodyKey: true,
  data: true,
  readAt: true,
  createdAt: true,
} as const;

/**
 * Buyer-facing notification reads. The rows already exist for every role — couriers get
 * decision alerts, studios and buyers get shipment updates — and `userId` is the only
 * filter, so an account can never see another person's inbox. The caller must pass an id
 * taken from the session, never from the request.
 */
export async function listAccountNotifications(userId: string, take = 50) {
  return getDatabase().notification.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take,
    select: notificationSelect,
  });
}

export type AccountNotificationRow = Awaited<ReturnType<typeof listAccountNotifications>>[number];

/**
 * One row, addressed by the pair that authorises it. A notification belongs to exactly one account, so
 * `userId` travels in the `where` rather than being checked afterwards: an id from another person's
 * inbox reads as missing instead of opening.
 */
export async function getAccountNotification(
  userId: string,
  id: string,
): Promise<AccountNotificationRow | null> {
  return getDatabase().notification.findFirst({
    where: { id, userId },
    select: notificationSelect,
  });
}

/**
 * Settles the single row the account just opened. `readAt: null` keeps it idempotent, so a reload of an
 * already-read notification writes nothing.
 */
export async function markAccountNotificationRead(userId: string, id: string): Promise<number> {
  const result = await getDatabase().notification.updateMany({
    where: { id, userId, readAt: null },
    data: { readAt: new Date() },
  });

  return result.count;
}

/** Settles every unread row in the account's own inbox. Returns how many actually changed. */
export async function markAllAccountNotificationsRead(userId: string): Promise<number> {
  const result = await getDatabase().notification.updateMany({
    where: { userId, readAt: null },
    data: { readAt: new Date() },
  });

  return result.count;
}

export async function countUnreadAccountNotifications(userId: string): Promise<number> {
  return getDatabase().notification.count({ where: { userId, readAt: null } });
}

export type AccountNotificationLinks = {
  orderNumber?: string;
  shipmentNumber?: string;
};

/**
 * `Notification.data` is JSON written by a workflow, so it is treated as untrusted here:
 * only these two references are read, and the order number must match the shape the
 * checkout issues before it becomes a link. Anything else renders as plain text.
 */
export function readNotificationLinks(data: unknown): AccountNotificationLinks {
  if (typeof data !== "object" || data === null) {
    return {};
  }

  const record = data as Record<string, unknown>;
  const shipmentNumber =
    typeof record.shipmentNumber === "string" && record.shipmentNumber.length <= 32
      ? record.shipmentNumber
      : undefined;
  const orderNumber =
    typeof record.orderNumber === "string" && ORDER_NUMBER_PATTERN.test(record.orderNumber)
      ? record.orderNumber
      : undefined;

  return { shipmentNumber, orderNumber };
}
