// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any -- Page-level fakes; no session, database or network is touched. */

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  row: null as any,
  marked: [] as string[],
}));

vi.mock("@/i18n/server", async () => {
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

vi.mock("@/features/account/notifications", () => ({
  getAccountNotification: async (_userId: string, id: string) =>
    state.row && state.row.id === id ? state.row : null,
  markAccountNotificationRead: async (userId: string, id: string) => {
    state.marked.push(`${userId}:${id}`);
  },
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

import AccountNotificationDetailPage from "@/app/(storefront)/account/notifications/[id]/page";

const NOTICE_ID = "766013d1-aa56-4bc9-baf2-cd7ff49221b2";

beforeEach(() => {
  state.marked = [];
  state.row = {
    id: NOTICE_ID,
    type: "shipment.delivered",
    titleKey: "delivery.notifications.delivered.title",
    bodyKey: "delivery.notifications.delivered.body",
    data: { shipmentNumber: "SHP-4271", orderNumber: "ORD-8842" },
    readAt: null,
    createdAt: new Date("2026-12-16T09:30:00.000Z"),
  };
});

async function renderDetail() {
  const element = await AccountNotificationDetailPage({
    params: Promise.resolve({ id: NOTICE_ID }),
  });
  const { renderToReadableStream } = await import("react-dom/server");
  const stream = await renderToReadableStream(element, {
    onError: (error: unknown) => {
      throw error;
    },
  });
  const chunks: Uint8Array[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value as Uint8Array);
  }
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return new TextDecoder().decode(merged);
}

describe("buyer notification detail read state", () => {
  it("marks an unread notice read and does not leave a stale New badge after doing so", async () => {
    const html = await renderDetail();

    expect(state.marked).toEqual([`user-buyer:${NOTICE_ID}`]);
    expect(html).toContain("View order");
    expect(html).toContain("Track SHP-4271");
    expect(html).not.toContain(">New<");
  });

  it("leaves an already-read notice untouched and shows no unread badge", async () => {
    state.row.readAt = new Date("2026-12-16T09:31:00.000Z");

    const html = await renderDetail();

    expect(state.marked).toEqual([]);
    expect(html).not.toContain(">New<");
  });
});
