// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any -- Page-level fakes; no session, database or network is touched. */

import { describe, expect, it, vi } from "vitest";
const rows = vi.hoisted(() => ({
  notifications: [] as any[],
  unread: 0,
}));

vi.mock("@/i18n/server", async () => {
  // The shipped dictionary and the shipped interpolator, so the assertion is on what a buyer's browser
  // receives rather than on a translator invented for the test.
  const { defaultTranslator } = await import("@/i18n/dictionary");
  return {
    getServerI18n: async () => ({
      t: defaultTranslator,
      locale: "en",
      dir: "ltr",
      formatDate: (value: Date) => new Date(value).toISOString().slice(0, 10),
      formatTime: (value: Date) => new Date(value).toISOString().slice(11, 16),
      formatDateTime: (value: Date) => new Date(value).toISOString(),
      formatCurrency: (value: unknown) => String(value),
      formatNumber: (value: unknown) => String(value),
    }),
  };
});

vi.mock("@/server/auth/guards", () => ({
  requireActor: async () => ({ id: "user-buyer", role: "CUSTOMER", vendorId: null }),
}));

vi.mock("@/features/account/actions", () => ({
  markAccountNotificationsReadAction: async () => ({ status: "idle" }),
}));

// The inbox queries are this screen's subject, not its dependency: `readNotificationLinks` keeps its
// published contract (two optional references out of an untrusted payload) so the links render.
vi.mock("@/features/account/notifications", () => ({
  listAccountNotifications: async () => rows.notifications,
  countUnreadAccountNotifications: async () => rows.unread,
  readNotificationLinks: (data: unknown) => {
    const record = (data ?? {}) as Record<string, unknown>;
    return {
      orderNumber: typeof record.orderNumber === "string" ? record.orderNumber : undefined,
      shipmentNumber: typeof record.shipmentNumber === "string" ? record.shipmentNumber : undefined,
    };
  },
}));

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: any }) => <a href={href}>{children}</a>,
}));

import AccountNotificationsPage from "@/app/(storefront)/account/notifications/page";

function notice(overrides: Record<string, unknown>) {
  return {
    id: "766013d1-aa56-4bc9-baf2-cd7ff49221b2",
    type: "shipment.delivered",
    titleKey: "delivery.notifications.delivered.title",
    bodyKey: "delivery.notifications.delivered.body",
    data: { shipmentNumber: "SHP-4271", orderNumber: "ORD-8842" },
    readAt: null,
    createdAt: new Date("2026-12-16T09:30:00.000Z"),
    ...overrides,
  };
}

async function renderInbox(items: any[]) {
  rows.notifications = items;
  rows.unread = items.length;

  const { renderToReadableStream } = await import("react-dom/server");
  const stream = await renderToReadableStream(
    <AccountNotificationsPage searchParams={Promise.resolve({})} params={Promise.resolve({})} />,
    {
      onError: (error: unknown) => {
        throw error;
      },
    },
  );
  const chunks: Uint8Array[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value as Uint8Array);
  }
  return new TextDecoder().decode(
    chunks.reduce((a, b) => {
      const merged = new Uint8Array(a.length + b.length);
      merged.set(a);
      merged.set(b, a.length);
      return merged;
    }, new Uint8Array()),
  );
}

/**
 * A buyer's notice is stored as a dictionary key plus the references its template names. The list read
 * those keys without handing over the references, so the template reached the screen with its placeholders
 * still in it — "Shipment {shipmentNumber} was delivered." — while the same row on the detail page and in
 * every other inbox said "Shipment SHP-4271 was delivered.".
 */
describe("buyer inbox message resolution", () => {
  it("interpolates the shipment number the template asks for", async () => {
    const html = await renderInbox([notice({})]);

    expect(html).toContain("Shipment SHP-4271 was delivered.");
  });

  it("interpolates the order number alongside the shipment number", async () => {
    const html = await renderInbox([
      notice({
        type: "shipment.preparation_required",
        titleKey: "delivery.notifications.preparationRequired.title",
        bodyKey: "delivery.notifications.preparationRequired.body",
      }),
    ]);

    expect(html).toContain("New delivery to prepare");
    expect(html).toContain("Shipment SHP-4271 for order ORD-8842 needs preparation.");
  });

  it("leaves a placeholder-free notice exactly as written", async () => {
    const html = await renderInbox([
      notice({
        type: "shipment.cancelled",
        titleKey: "delivery.notifications.cancelled.title",
        bodyKey: "delivery.notifications.cancelled.title",
        data: {},
      }),
    ]);

    expect(html).toContain("Shipment cancelled");
  });

  it("falls back instead of printing a placeholder the payload cannot fill", async () => {
    const html = await renderInbox([notice({ data: { orderNumber: "ORD-8842" } })]);

    expect(html).toContain("Open your orders or deliveries to see the latest status.");
    expect(html).not.toContain("Shipment {shipmentNumber}");
  });

  it("never shows an unresolved reference, whatever the row holds", async () => {
    const html = await renderInbox([
      notice({}),
      notice({ data: null }),
      notice({ data: { shipmentNumber: 42, orderNumber: "x".repeat(200) } }),
      notice({ bodyKey: "delivery.notifications.unknown.key" }),
    ]);

    expect(html).not.toContain("{shipmentNumber}");
    expect(html).not.toContain("{orderNumber}");
    expect(html).not.toContain("delivery.notifications.unknown.key");
    expect(html).not.toContain("undefined");
  });
});
