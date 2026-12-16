/**
 * The administrator's inbox, as pure presentation rules with no database in sight, so the bell, the page and
 * the unread count group from one table rather than three.
 *
 * Administrators are addressed by the workflows that need a decision from them: a seller who submitted
 * verification, a courier application an administrator has to look at, a dispute raised against a delivery,
 * a listing waiting in the review queue. `Notification.type` is free-form text written by the producer, so
 * grouping is by prefix and never by an exhaustive list — an unrecognised type still has to land somewhere
 * readable rather than vanish from the inbox.
 */
export type AdminNotificationGroup = "deliveries" | "sellers" | "drivers" | "catalog" | "other";

export const ADMIN_NOTIFICATION_GROUPS: readonly AdminNotificationGroup[] = [
  "deliveries",
  "sellers",
  "drivers",
  "catalog",
  "other",
];

/** The filter strip offers the groups an administrator's inbox actually holds, plus everything. */
export type AdminInboxFilter = AdminNotificationGroup | "all";

export const ADMIN_INBOX_FILTERS: readonly AdminInboxFilter[] = [
  "all",
  "deliveries",
  "sellers",
  "drivers",
  "catalog",
];

export function normalizeAdminInboxFilter(value: string | string[] | undefined): AdminInboxFilter {
  return typeof value === "string" && (ADMIN_INBOX_FILTERS as readonly string[]).includes(value)
    ? (value as AdminInboxFilter)
    : "all";
}

export function adminNotificationGroup(type: string): AdminNotificationGroup {
  if (type.startsWith("shipment.") || type.startsWith("delivery.")) return "deliveries";
  if (type.startsWith("vendor_")) return "sellers";
  if (type.startsWith("courier_application") || type.startsWith("managed_courier_"))
    return "drivers";
  if (type.startsWith("product_")) return "catalog";
  return "other";
}

export interface AdminNotificationSection<T> {
  group: AdminNotificationGroup;
  items: T[];
  unread: number;
}

/** Sections in `ADMIN_NOTIFICATION_GROUPS` order, empty ones dropped, unread counted per section. */
export function groupAdminNotifications<T extends { type: string; readAt: Date | null }>(
  rows: readonly T[],
): { sections: AdminNotificationSection<T>[]; unreadTotal: number } {
  const buckets = new Map<AdminNotificationGroup, T[]>();
  let unreadTotal = 0;

  for (const row of rows) {
    const group = adminNotificationGroup(row.type);
    const bucket = buckets.get(group);
    if (bucket) {
      bucket.push(row);
    } else {
      buckets.set(group, [row]);
    }
    if (!row.readAt) unreadTotal += 1;
  }

  const sections = ADMIN_NOTIFICATION_GROUPS.filter((group) => buckets.has(group)).map((group) => {
    const items = buckets.get(group) as T[];
    return { group, items, unread: items.filter((item) => !item.readAt).length };
  });

  return { sections, unreadTotal };
}

/** How many rows the bell shows before sending the administrator to the full inbox. */
export const ADMIN_INBOX_PREVIEW_COUNT = 8;
