// @vitest-environment node

import { describe, expect, it } from "vitest";

import {
  ADMIN_INBOX_FILTERS,
  ADMIN_NOTIFICATION_GROUPS,
  adminNotificationGroup,
  groupAdminNotifications,
  normalizeAdminInboxFilter,
} from "@/features/admin/notifications";

function row(type: string, read = false) {
  return { id: `${type}-${read ? "read" : "new"}`, type, readAt: read ? new Date(0) : null };
}

describe("adminNotificationGroup", () => {
  it.each([
    ["shipment.picked_up", "deliveries"],
    ["delivery.dispute.opened", "deliveries"],
    ["vendor_verification_approved", "sellers"],
    ["vendor_document_rejected", "sellers"],
    ["courier_application_needs_review", "drivers"],
    ["managed_courier_activated", "drivers"],
    ["product_submitted_1", "catalog"],
  ])("sorts %s under %s", (type, group) => {
    expect(adminNotificationGroup(type)).toBe(group);
  });

  it("keeps a type it has never seen readable instead of dropping it", () => {
    expect(adminNotificationGroup("payout_reversed")).toBe("other");
  });
});

describe("groupAdminNotifications", () => {
  it("returns one section per group in table order, with unread counted inside it", () => {
    const { sections, unreadTotal } = groupAdminNotifications([
      row("product_submitted_1"),
      row("shipment.picked_up", true),
      row("vendor_verification_approved"),
      row("shipment.delivered"),
      row("payout_reversed"),
    ]);

    expect(sections.map((section) => section.group)).toEqual([
      "deliveries",
      "sellers",
      "catalog",
      "other",
    ]);
    expect(sections.map((section) => section.unread)).toEqual([1, 1, 1, 1]);
    expect(unreadTotal).toBe(4);
  });

  it("drops the groups an inbox does not hold", () => {
    const { sections } = groupAdminNotifications([row("shipment.delivered")]);
    expect(sections.map((section) => section.group)).toEqual(["deliveries"]);
  });

  it("counts nothing unread on an inbox that has been opened", () => {
    const { unreadTotal } = groupAdminNotifications([row("shipment.delivered", true)]);
    expect(unreadTotal).toBe(0);
  });
});

describe("normalizeAdminInboxFilter", () => {
  it("accepts the filters the strip offers and defaults everything else to all", () => {
    expect(normalizeAdminInboxFilter("sellers")).toBe("sellers");
    expect(normalizeAdminInboxFilter("all")).toBe("all");
    expect(normalizeAdminInboxFilter(["deliveries"])).toBe("all");
    expect(normalizeAdminInboxFilter("payments")).toBe("all");
    expect(normalizeAdminInboxFilter(undefined)).toBe("all");
  });

  it("never offers a filter for a group it cannot label", () => {
    for (const filter of ADMIN_INBOX_FILTERS) {
      if (filter === "all") continue;
      expect(ADMIN_NOTIFICATION_GROUPS).toContain(filter);
    }
  });
});
