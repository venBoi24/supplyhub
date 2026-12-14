import { describe, expect, it } from "vitest";

import {
  activeCourierTab,
  courierDockTabs,
  courierSidebarTabs,
  courierSidebarTabsForRole,
  courierTabsForRole,
  deliveryCompanyTabs,
  isCourierTabActive,
} from "@/components/delivery/courier-tabs";
import {
  COURIER_NOTIFICATION_GROUPS,
  courierNotificationGroup,
  groupCourierNotifications,
  normalizeCourierInboxFilter,
} from "@/features/delivery/courier-notifications";
import {
  computeCourierPerformance,
  courierClosureTime,
  localDayKey,
  type CourierPerformanceRow,
} from "@/features/delivery/courier-performance";
import {
  courierQueueRank,
  groupCourierShipments,
  normalizeCourierDeliveryTab,
} from "@/features/delivery/courier-queue";
import {
  courierStage,
  isClosedDelivery,
  isStageComplete,
  navigationTarget,
} from "@/features/delivery/courier-stages";
import { decideGpsHealth } from "@/features/delivery/gps-health";
import type { ShipmentStatus } from "@/generated/prisma/enums";

const at = (day: number, hour = 10) => new Date(2026, 11, day, hour, 0, 0);

function shipment(status: ShipmentStatus, updatedAt: Date, id: string = status) {
  return { id, status, updatedAt };
}

describe("courier navigation map", () => {
  it("lists all nine destinations in the desktop rail and keeps the dock at five without More", () => {
    expect(courierSidebarTabs.map((tab) => tab.href)).toEqual([
      "/courier",
      "/courier/offers",
      "/courier/deliveries",
      "/courier/map",
      "/courier/earnings",
      "/courier/performance",
      "/courier/reviews",
      "/courier/notifications",
      "/courier/settings",
    ]);
    expect(courierDockTabs.map((tab) => tab.href)).toEqual([
      "/courier",
      "/courier/deliveries",
      "/courier/map",
      "/courier/earnings",
      "/courier/settings",
    ]);
    for (const tab of [...courierSidebarTabs, ...courierDockTabs]) {
      expect(tab.href).not.toContain("/more");
      expect(tab.labelKey).not.toContain("more");
    }
  });

  it("gives a delivery company its own three-page console", () => {
    expect(courierSidebarTabsForRole("DELIVERY_COMPANY")).toBe(deliveryCompanyTabs);
    expect(courierTabsForRole("DELIVERY_COMPANY")).toBe(deliveryCompanyTabs);
    expect(courierTabsForRole("CUSTOMER")).toEqual([]);
  });

  it("marks only the owning destination active and picks the longest prefix for the breadcrumb", () => {
    const offers = courierSidebarTabs.find((tab) => tab.href === "/courier/offers")!;
    const deliveries = courierSidebarTabs.find((tab) => tab.href === "/courier/deliveries")!;
    expect(isCourierTabActive("/courier/offers", offers)).toBe(true);
    expect(isCourierTabActive("/courier/offers", deliveries)).toBe(false);
    expect(isCourierTabActive("/courier/shipments/abc", deliveries)).toBe(true);
    expect(activeCourierTab("/courier/settings/vehicle")?.href).toBe("/courier/settings");
    expect(activeCourierTab("/courier/offers")?.href).toBe("/courier/offers");
    expect(activeCourierTab("/courier")?.href).toBe("/courier");
    expect(activeCourierTab("/courier/unknown")).toBeNull();
  });
});

describe("courier delivery queue", () => {
  const rows = [
    shipment("ASSIGNED", at(1, 9), "assigned"),
    shipment("ACCEPTED", at(2, 9), "accepted"),
    shipment("ARRIVED_AT_PICKUP", at(3, 9), "at-pickup"),
    shipment("PICKED_UP", at(4, 9), "picked"),
    shipment("IN_TRANSIT", at(5, 9), "transit"),
    shipment("OUT_FOR_DELIVERY", at(6, 9), "out"),
    shipment("ARRIVED_AT_DESTINATION", at(7, 9), "at-destination"),
    shipment("DELIVERED", at(8, 9), "delivered"),
    shipment("FAILED", at(9, 9), "failed"),
    shipment("RETURNED", at(10, 9), "returned"),
    shipment("CANCELLED", at(11, 9), "cancelled"),
  ];

  it("splits real stored statuses into the tabs without inventing a stage", () => {
    const grouped = groupCourierShipments(rows);
    expect(grouped.awaitingPickup.map((row) => row.id)).toEqual([
      "at-pickup",
      "accepted",
      "assigned",
    ]);
    expect(grouped.inProgress.map((row) => row.id)).toEqual([
      "at-destination",
      "out",
      "transit",
      "picked",
    ]);
    expect(grouped.completed.map((row) => row.id)).toEqual(["delivered"]);
    expect(grouped.issues.map((row) => row.id)).toEqual(["cancelled", "returned", "failed"]);
    expect(grouped.history.map((row) => row.id)).toEqual([
      "delivered",
      "failed",
      "returned",
      "cancelled",
    ]);
  });

  it("orders the live queue by where the parcel is waiting, newest first within a status", () => {
    const grouped = groupCourierShipments([
      ...rows,
      shipment("ACCEPTED", at(12, 9), "accepted-newer"),
    ]);
    expect(grouped.queue.map((row) => row.id)).toEqual([
      "at-destination",
      "at-pickup",
      "out",
      "picked",
      "transit",
      "accepted-newer",
      "accepted",
      "assigned",
    ]);
    expect(courierQueueRank("DELIVERED")).toBe(9);
  });

  it("falls back to the active tab for unknown tab params", () => {
    expect(normalizeCourierDeliveryTab("issues")).toBe("issues");
    expect(normalizeCourierDeliveryTab(["completed"])).toBe("completed");
    expect(normalizeCourierDeliveryTab("nope")).toBe("active");
    expect(normalizeCourierDeliveryTab(undefined)).toBe("active");
  });
});

describe("courier notification groups", () => {
  it("classifies by the stored notification type, leaving unknown types in other", () => {
    expect(courierNotificationGroup("shipment.offer")).toBe("offers");
    expect(courierNotificationGroup("shipment.matched")).toBe("offers");
    expect(courierNotificationGroup("shipment.delivered")).toBe("deliveries");
    expect(courierNotificationGroup("courier_application_approved")).toBe("account");
    expect(courierNotificationGroup("courier_document_rejected")).toBe("account");
    expect(courierNotificationGroup("managed_courier_activated")).toBe("account");
    expect(courierNotificationGroup("delivery.dispute.opened")).toBe("support");
    expect(courierNotificationGroup("something.else")).toBe("other");
  });

  it("orders sections by group, drops empty ones and counts unread per section", () => {
    const { sections, unreadTotal } = groupCourierNotifications([
      { id: "a", type: "shipment.offer", readAt: null },
      { id: "b", type: "delivery.dispute.replied", readAt: at(1) },
      { id: "c", type: "shipment.offer", readAt: at(2) },
      { id: "d", type: "shipment.picked_up", readAt: null },
      { id: "e", type: "unmapped", readAt: null },
    ]);
    expect(sections.map((section) => section.group)).toEqual([
      "offers",
      "deliveries",
      "support",
      "other",
    ]);
    expect(sections.map((section) => section.items.map((row) => row.id))).toEqual([
      ["a", "c"],
      ["d"],
      ["b"],
      ["e"],
    ]);
    expect(sections.map((section) => section.unread)).toEqual([1, 1, 0, 1]);
    expect(unreadTotal).toBe(3);
    expect(COURIER_NOTIFICATION_GROUPS).toEqual([
      "offers",
      "deliveries",
      "account",
      "support",
      "other",
    ]);
  });

  it("normalizes the inbox filter and never offers an other-only tab", () => {
    expect(normalizeCourierInboxFilter("support")).toBe("support");
    expect(normalizeCourierInboxFilter(["account"])).toBe("account");
    expect(normalizeCourierInboxFilter("other")).toBe("all");
    expect(normalizeCourierInboxFilter(undefined)).toBe("all");
  });
});

describe("courier delivery stages", () => {
  it("maps stored statuses onto the physical stages and closes at terminal statuses", () => {
    expect(courierStage("ASSIGNED")).toBe("toSeller");
    expect(courierStage("ACCEPTED")).toBe("toSeller");
    expect(courierStage("ARRIVED_AT_PICKUP")).toBe("handover");
    expect(courierStage("PICKED_UP")).toBe("toBuyer");
    expect(courierStage("IN_TRANSIT")).toBe("toBuyer");
    expect(courierStage("OUT_FOR_DELIVERY")).toBe("toBuyer");
    expect(courierStage("ARRIVED_AT_DESTINATION")).toBe("complete");
    for (const status of ["DELIVERED", "FAILED", "RETURNED", "CANCELLED"] as const) {
      expect(courierStage(status)).toBeNull();
      expect(isClosedDelivery(status)).toBe(true);
    }
  });

  it("only marks stages before the current one complete, never on a closed job", () => {
    expect(isStageComplete("ARRIVED_AT_PICKUP", "toSeller")).toBe(true);
    expect(isStageComplete("ARRIVED_AT_PICKUP", "handover")).toBe(false);
    expect(isStageComplete("PICKED_UP", "handover")).toBe(true);
    expect(isStageComplete("PICKED_UP", "toBuyer")).toBe(false);
    expect(isStageComplete("DELIVERED", "toSeller")).toBe(false);
  });

  it("routes the map to the seller until pickup and the buyer afterwards", () => {
    expect(navigationTarget("ACCEPTED")).toBe("pickup");
    expect(navigationTarget("ARRIVED_AT_PICKUP")).toBe("pickup");
    expect(navigationTarget("PICKED_UP")).toBe("dropoff");
    expect(navigationTarget("ARRIVED_AT_DESTINATION")).toBe("dropoff");
    expect(navigationTarget("DELIVERED")).toBeNull();
  });
});

describe("courier GPS health", () => {
  const now = at(14, 12).getTime();

  it("reports browser geolocation state faithfully before looking at fixes", () => {
    expect(
      decideGpsHealth({ state: "denied", accuracyMeters: null, lastSeenAt: null, now }).key,
    ).toBe("denied");
    expect(
      decideGpsHealth({ state: "unsupported", accuracyMeters: null, lastSeenAt: null, now }).key,
    ).toBe("unsupported");
    expect(
      decideGpsHealth({ state: "idle", accuracyMeters: null, lastSeenAt: null, now }).key,
    ).toBe("off");
    expect(
      decideGpsHealth({ state: "locating", accuracyMeters: null, lastSeenAt: null, now }).key,
    ).toBe("locating");
  });

  it("calls a stale fix stale whether locating or sharing", () => {
    const staleAt = now - 61_000;
    expect(
      decideGpsHealth({ state: "locating", accuracyMeters: null, lastSeenAt: staleAt, now }).key,
    ).toBe("stale");
    expect(
      decideGpsHealth({ state: "sharing", accuracyMeters: 10, lastSeenAt: staleAt, now }).key,
    ).toBe("stale");
  });

  it("reports weak accuracy and a fresh accurate fix with the exact age", () => {
    const weak = decideGpsHealth({
      state: "sharing",
      accuracyMeters: 120,
      lastSeenAt: now - 4_000,
      now,
    });
    expect(weak.key).toBe("weak");
    expect(weak.tone).toBe("warning");
    expect(weak.ageMs).toBe(4_000);

    const good = decideGpsHealth({
      state: "sharing",
      accuracyMeters: 12,
      lastSeenAt: now + 5_000,
      now,
    });
    expect(good).toMatchObject({ key: "connected", tone: "success", ageMs: 0 });
  });
});

describe("courier performance", () => {
  const now = at(14, 12);

  function row(
    status: ShipmentStatus,
    closedAt: Date | null,
    estimatedDeliveryAt: Date | null = null,
  ): CourierPerformanceRow {
    const base: CourierPerformanceRow = {
      status,
      deliveredAt: null,
      failedAt: null,
      returnedAt: null,
      cancelledAt: null,
      estimatedDeliveryAt,
    };
    if (status === "DELIVERED") base.deliveredAt = closedAt;
    if (status === "FAILED") base.failedAt = closedAt;
    if (status === "RETURNED") base.returnedAt = closedAt;
    if (status === "CANCELLED") base.cancelledAt = closedAt;
    return base;
  }

  it("reads closure time from the column matching the terminal status", () => {
    expect(courierClosureTime(row("DELIVERED", at(14, 10)))).toEqual(at(14, 10));
    expect(courierClosureTime(row("FAILED", at(14, 10)))).toEqual(at(14, 10));
    expect(courierClosureTime(row("DELIVERED", null))).toBeNull();
  });

  it("counts only stamped closures inside the window and leaves empty rates null", () => {
    const rows = [
      row("DELIVERED", at(14, 10), at(14, 11)),
      row("DELIVERED", at(13, 10), at(13, 9)),
      row("DELIVERED", at(12, 10), null),
      row("FAILED", at(11, 10)),
      row("CANCELLED", at(9, 10)),
      row("DELIVERED", at(1, 10), at(1, 11)),
      row("DELIVERED", null, at(13, 11)),
      row("FAILED", at(20, 10)),
    ];
    const summary = computeCourierPerformance(rows, now, 7);

    expect(summary.windowDays).toBe(7);
    expect(summary.loaded).toBe(rows.length);
    expect(summary.closed).toBe(5);
    expect(summary.delivered).toBe(3);
    expect(summary.undelivered).toBe(2);
    expect(summary.completionRate).toBeCloseTo(3 / 5);
    expect(summary.promised).toBe(2);
    expect(summary.onTime).toBe(1);
    expect(summary.onTimeRate).toBeCloseTo(1 / 2);
    expect(summary.peak).toBe(1);
    expect(summary.perDay).toHaveLength(7);
    expect(summary.perDay[0]?.key).toBe("2026-12-08");
    expect(summary.perDay[6]?.key).toBe(localDayKey(now));
    expect(summary.perDay.map((day) => day.count)).toEqual([0, 0, 0, 0, 1, 1, 1]);

    const empty = computeCourierPerformance([], now);
    expect(empty.closed).toBe(0);
    expect(empty.completionRate).toBeNull();
    expect(empty.onTimeRate).toBeNull();
    expect(empty.peak).toBe(0);
    expect(empty.perDay).toHaveLength(30);
  });
});
