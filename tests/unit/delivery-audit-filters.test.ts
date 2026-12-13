import { describe, expect, it } from "vitest";

import {
  DELIVERY_AUDIT_ACTIONS,
  deliveryAuditWhere,
  parseAuditDay,
} from "@/server/delivery/queries";

describe("delivery audit filters", () => {
  it("covers every courier, company and shipment action and nothing else", () => {
    expect(DELIVERY_AUDIT_ACTIONS).toEqual(
      expect.arrayContaining([
        "COURIER_APPROVED",
        "COURIER_INVITATION_CREATED",
        "COURIER_ACCOUNT_ACTIVATED",
        "DELIVERY_COMPANY_APPROVED",
        "DELIVERY_FEE_CONFIRMED",
        "SHIPMENT_DELIVERED",
        "SHIPMENT_REASSIGNED",
      ]),
    );
    for (const action of DELIVERY_AUDIT_ACTIONS) {
      expect(
        action.startsWith("COURIER_") ||
          action.startsWith("DELIVERY_") ||
          action.startsWith("SHIPMENT_"),
      ).toBe(true);
    }
    expect(DELIVERY_AUDIT_ACTIONS).not.toContain("VENDOR_APPROVED");
    expect(DELIVERY_AUDIT_ACTIONS).not.toContain("ORDER_PLACED");
    expect(DELIVERY_AUDIT_ACTIONS).not.toContain("USER_SUSPENDED");
  });

  it("shows the whole delivery domain when no filter is chosen", () => {
    expect(deliveryAuditWhere()).toEqual({ action: { in: DELIVERY_AUDIT_ACTIONS } });
  });

  it("narrows to one action, one actor and an inclusive local-day range", () => {
    const where = deliveryAuditWhere({
      action: "SHIPMENT_DELIVERED",
      actorId: "user-1",
      from: "2026-12-01",
      to: "2026-12-13",
    });

    expect(where.action).toEqual({ in: ["SHIPMENT_DELIVERED"] });
    expect(where.actorId).toBe("user-1");

    const range = where.createdAt as { gte: Date; lte: Date };
    expect(range.gte.getFullYear()).toBe(2026);
    expect(range.gte.getMonth()).toBe(11);
    expect(range.gte.getDate()).toBe(1);
    expect(range.gte.getHours()).toBe(0);
    expect(range.lte.getDate()).toBe(13);
    expect(range.lte.getHours()).toBe(23);
    expect(range.lte.getMinutes()).toBe(59);
  });

  it("searches target fields and the actor, trimming the term", () => {
    const where = deliveryAuditWhere({ q: "  george  " });
    expect(Array.isArray(where.OR) && where.OR).toHaveLength(4);
    expect(JSON.stringify(where.OR)).toContain('"george"');
    expect(JSON.stringify(where.OR)).toContain("targetId");
    expect(JSON.stringify(where.OR)).toContain("email");
  });

  it("ignores a calendar day it cannot parse instead of guessing one", () => {
    expect(parseAuditDay(undefined, false)).toBeUndefined();
    expect(parseAuditDay("", false)).toBeUndefined();
    expect(parseAuditDay("12/01/2026", true)).toBeUndefined();
    expect(deliveryAuditWhere({ from: "12/01/2026", to: "tomorrow" })).toEqual({
      action: { in: DELIVERY_AUDIT_ACTIONS },
    });
  });

  it("builds midnight and end-of-day boundaries for a valid day", () => {
    const start = parseAuditDay("2026-12-13", false);
    const end = parseAuditDay("2026-12-13", true);
    expect(start?.getHours()).toBe(0);
    expect(start?.getMilliseconds()).toBe(0);
    expect(end?.getHours()).toBe(23);
    expect(end?.getSeconds()).toBe(59);
    expect(end?.getMilliseconds()).toBe(999);
  });
});
