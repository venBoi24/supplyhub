// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- In-memory Prisma facade; no database is contacted. */

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  db: {} as any,
  created: [] as any[],
}));

vi.mock("@/server/db/client", () => ({ getDatabase: () => state.db }));

vi.mock("@/lib/logging/logger", () => ({
  logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}));

import { notifyAdmins } from "@/server/delivery/notifications";

const request = {
  type: "courier_application_needs_review",
  titleKey: "delivery.notifications.courierApplicationNeedsReview.title",
  bodyKey: "delivery.notifications.courierApplicationNeedsReview.body",
  dedupeKey: "courier-application:application-1:needs-review:1700000000000",
  data: { applicationId: "application-1", courierId: "courier-1" },
};

beforeEach(() => {
  state.created = [];
  state.db = {
    user: {
      findMany: vi.fn(async () => [{ id: "admin-1" }, { id: "admin-2" }]),
    },
    notification: {
      createMany: vi.fn(async ({ data }: any) => {
        state.created.push(...data);
        return { count: data.length };
      }),
    },
  };
});

describe("notifyAdmins", () => {
  it("gives every active administrator their own row", async () => {
    await notifyAdmins(request as any);

    expect(state.db.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { role: "ADMIN", status: "ACTIVE" },
        select: { id: true },
      }),
    );
    expect(state.created.map((row) => row.userId)).toEqual(["admin-1", "admin-2"]);
  });

  it("makes the dedupe key per recipient because the column is globally unique", async () => {
    await notifyAdmins(request as any);

    expect(state.created.map((row) => row.dedupeKey)).toEqual([
      `${request.dedupeKey}:admin-1`,
      `${request.dedupeKey}:admin-2`,
    ]);
    expect(new Set(state.created.map((row) => row.dedupeKey)).size).toBe(2);
  });

  it("writes nothing when there is no administrator to alert", async () => {
    state.db.user.findMany.mockResolvedValueOnce([]);

    await notifyAdmins(request as any);

    expect(state.created).toEqual([]);
    expect(state.db.notification.createMany).not.toHaveBeenCalled();
  });

  it("leaves the submission intact when the administrator lookup fails", async () => {
    state.db.user.findMany.mockRejectedValueOnce(new Error("connection reset"));

    await expect(notifyAdmins(request as any)).resolves.toBeUndefined();
    expect(state.created).toEqual([]);
  });
});
