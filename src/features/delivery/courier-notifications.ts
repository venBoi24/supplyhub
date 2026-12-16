/**
 * How a courier's inbox is read. The group comes from the `type` string that the workflow which created the
 * row stored (`shipment.offer`, `courier_application_approved`, `delivery.dispute.resolved`, …), so a notice
 * is sorted by what actually happened to the courier rather than by a label someone typed. Nothing here
 * invents a category: an unrecognised type stays in `other` and is still shown.
 */
export type CourierNotificationGroup = "offers" | "deliveries" | "account" | "support" | "other";

export const COURIER_NOTIFICATION_GROUPS: readonly CourierNotificationGroup[] = [
  "offers",
  "deliveries",
  "account",
  "support",
  "other",
];

/** Offers, the driver who took one, and a board that ran out of drivers all belong to the same decision. */
const OFFER_TYPES = new Set(["shipment.offer", "shipment.matched", "shipment.no_driver"]);

export function courierNotificationGroup(type: string): CourierNotificationGroup {
  if (OFFER_TYPES.has(type)) return "offers";
  if (type.startsWith("shipment.")) return "deliveries";
  if (
    type.startsWith("courier_application_") ||
    type.startsWith("courier_document_") ||
    type.startsWith("managed_courier_")
  ) {
    return "account";
  }
  if (type.startsWith("delivery.dispute")) return "support";
  return "other";
}

/** The inbox opens on everything; a section link narrows it to one group. */
export type CourierInboxFilter = CourierNotificationGroup | "all";

export const COURIER_INBOX_FILTERS: readonly CourierInboxFilter[] = [
  "all",
  "offers",
  "deliveries",
  "account",
  "support",
];

export function normalizeCourierInboxFilter(
  value: string | string[] | undefined,
): CourierInboxFilter {
  const raw = Array.isArray(value) ? value[0] : value;
  return COURIER_INBOX_FILTERS.includes(raw as CourierInboxFilter)
    ? (raw as CourierInboxFilter)
    : "all";
}

export type CourierNotificationSection<T> = {
  group: CourierNotificationGroup;
  items: T[];
  unread: number;
};

/**
 * Where a notice of each group honestly lands inside the courier's own workspace. The inbox row and the
 * notification's own page read this one map, so a group can never point at two different screens.
 */
export const COURIER_GROUP_DESTINATIONS: Record<CourierNotificationGroup, string> = {
  offers: "/courier/offers",
  deliveries: "/courier/deliveries",
  account: "/courier/settings/verification",
  support: "/courier/settings/issues",
  other: "/courier/support",
};

/**
 * The dictionary key that names a group in the courier's own copy. Both the inbox section heading and the
 * notification's own page ask for the same string, so a group is never labelled two different ways.
 */
export function courierGroupLabelKey(group: CourierNotificationGroup): string {
  return `delivery.courierApp.notifications.group${group.charAt(0).toUpperCase()}${group.slice(1)}`;
}

/**
 * Sections in table order, empty ones dropped, rows kept in the newest-first order the query returned.
 * Pure so the grouping and the unread counts can be pinned without a database.
 */
export function groupCourierNotifications<T extends { type: string; readAt: Date | null }>(
  rows: readonly T[],
): { sections: CourierNotificationSection<T>[]; unreadTotal: number } {
  const sections = new Map<CourierNotificationGroup, CourierNotificationSection<T>>();

  for (const row of rows) {
    const group = courierNotificationGroup(row.type);
    const section = sections.get(group) ?? { group, items: [], unread: 0 };
    section.items.push(row);
    if (row.readAt === null) {
      section.unread += 1;
    }
    sections.set(group, section);
  }

  return {
    sections: COURIER_NOTIFICATION_GROUPS.flatMap((group) => {
      const section = sections.get(group);
      return section ? [section] : [];
    }),
    unreadTotal: rows.reduce((total, row) => total + (row.readAt === null ? 1 : 0), 0),
  };
}
