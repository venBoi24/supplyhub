/**
 * The seller inbox, as pure presentation rules with no database in sight, so the list, the dropdown and
 * the unread count are grouped by one table rather than three.
 *
 * A seller's rows arrive from the workflows that already exist: shipment progress on their own orders,
 * document and identity decisions on their shop, and activation events on the drivers they added. The
 * `type` column is the only thing that says which, and it is free-form text written by the producer, so
 * grouping is by prefix and never by an exhaustive list — an unrecognised type still has to land somewhere
 * readable rather than disappear from the inbox.
 */
export type StudioNotificationGroup = "deliveries" | "shop" | "drivers" | "account" | "other";

export const STUDIO_NOTIFICATION_GROUPS: readonly StudioNotificationGroup[] = [
  "deliveries",
  "shop",
  "drivers",
  "account",
  "other",
];

/** The filter strip offers the groups a seller's inbox actually holds, plus everything. */
export type StudioInboxFilter = StudioNotificationGroup | "all";

export const STUDIO_INBOX_FILTERS: readonly StudioInboxFilter[] = [
  "all",
  "deliveries",
  "shop",
  "drivers",
  "account",
];

export function normalizeStudioInboxFilter(
  value: string | string[] | undefined,
): StudioInboxFilter {
  return typeof value === "string" && (STUDIO_INBOX_FILTERS as readonly string[]).includes(value)
    ? (value as StudioInboxFilter)
    : "all";
}

export function studioNotificationGroup(type: string): StudioNotificationGroup {
  if (type.startsWith("shipment.")) return "deliveries";
  if (type.startsWith("vendor_document_") || type.startsWith("vendor_verification_")) return "shop";
  if (type.startsWith("managed_courier_")) return "drivers";
  if (type.startsWith("product_submitted_")) return "account";
  return "other";
}

export interface StudioNotificationSection<T> {
  group: StudioNotificationGroup;
  items: T[];
  unread: number;
}

/** Sections in `STUDIO_NOTIFICATION_GROUPS` order, empty ones dropped, unread counted per section. */
export function groupStudioNotifications<T extends { type: string; readAt: Date | null }>(
  rows: readonly T[],
): { sections: StudioNotificationSection<T>[]; unreadTotal: number } {
  const buckets = new Map<StudioNotificationGroup, T[]>();
  let unreadTotal = 0;

  for (const row of rows) {
    const group = studioNotificationGroup(row.type);
    const bucket = buckets.get(group);
    if (bucket) {
      bucket.push(row);
    } else {
      buckets.set(group, [row]);
    }
    if (!row.readAt) unreadTotal += 1;
  }

  const sections = STUDIO_NOTIFICATION_GROUPS.filter((group) => buckets.has(group)).map((group) => {
    const items = buckets.get(group) as T[];
    return { group, items, unread: items.filter((item) => !item.readAt).length };
  });

  return { sections, unreadTotal };
}

/** How many rows the dropdown shows before sending the seller to the full inbox. */
export const STUDIO_INBOX_PREVIEW_COUNT = 8;

/**
 * Reading a stored row out loud.
 *
 * `titleKey` and `bodyKey` hold dictionary keys written by the workflow that produced the notice, in the
 * locale-neutral form `t()` resolves. A producer is free to write a literal sentence instead, and a
 * literal passes through `t()` unchanged — so the caller cannot tell the two apart by the result alone and
 * has to compare against the input. An unresolvable title falls back to the group's own name rather than
 * printing a dotted key, and an unresolved body is dropped: a message with `{shipmentNumber}` still in it
 * is worse than no second line at all.
 */
export interface StudioNotificationMessage {
  title: string;
  body: string | null;
}

export function studioNotificationMessage(
  t: (key: string, vars?: Record<string, string | number>) => string,
  row: { titleKey: string; bodyKey: string; data: unknown; type: string },
  groupName: string,
): StudioNotificationMessage {
  const title = t(row.titleKey);
  const body = t(row.bodyKey, studioNotificationVars(row.data));

  return {
    title: title === row.titleKey ? groupName : title,
    body: body === row.bodyKey || body.includes("{") ? null : body,
  };
}

/**
 * Only the references a message template can legitimately need. `data` is JSON a workflow wrote, so it is
 * read defensively: anything unexpected is ignored rather than interpolated into a sentence.
 */
export function studioNotificationVars(data: unknown): Record<string, string | number> {
  if (typeof data !== "object" || data === null) {
    return {};
  }

  const record = data as Record<string, unknown>;
  const vars: Record<string, string | number> = {};

  for (const key of ["shipmentNumber", "orderNumber", "note"] as const) {
    const value = record[key];
    if (typeof value === "string" && value.length <= 64) {
      vars[key] = value;
    }
  }

  if (typeof record.count === "number" && Number.isFinite(record.count)) {
    vars.count = record.count;
  }

  return vars;
}
