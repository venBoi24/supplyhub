// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- read-only Prisma stubs; no database is contacted. */

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  vendor: null as any,
  args: null as any,
}));

vi.mock("@/server/db/client", () => ({
  getDatabase: () => ({
    vendor: {
      findUnique: async (args: any) => {
        state.args = args;
        return state.vendor;
      },
    },
  }),
}));

import { readVerificationWatch } from "@/server/vendors/verification-watch";
import { WATCH_GIVE_UP_AFTER_MS } from "@/features/vendors/capture-watch";

const selfieRow = {
  id: "doc_selfie",
  type: "SELFIE",
  contentType: "image/jpeg",
  byteSize: 300_000,
  createdAt: new Date("2026-12-08T09:30:00.000Z"),
};

function vendorWith(overrides: Record<string, unknown> = {}) {
  return {
    id: "vendor_1",
    status: "APPROVED",
    verificationStatus: "NOT_SUBMITTED",
    documents: [selfieRow],
    verificationHandoffs: [{ redeemedAt: new Date("2026-12-08T09:28:00.000Z") }],
    ...overrides,
  };
}

beforeEach(() => {
  state.vendor = null;
  state.args = null;
});

describe("readVerificationWatch", () => {
  it("answers with the selfie the desktop is waiting for, in the shape the poll can carry", async () => {
    state.vendor = vendorWith();

    await expect(readVerificationWatch("user_1")).resolves.toEqual({
      selfie: { ...selfieRow, createdAt: "2026-12-08T09:30:00.000Z" },
      phoneOpened: true,
      frozen: false,
    });
  });

  it("says nothing about bytes and never leaks the storage key", async () => {
    state.vendor = vendorWith();

    const result = await readVerificationWatch("user_1");
    // The upload row's `storageKey`, `contentHash` and `reviewNote` are the columns a poll has no
    // business returning, and the select is what keeps them out rather than a later delete.
    expect(state.args.select.documents.select).toEqual({
      id: true,
      type: true,
      contentType: true,
      byteSize: true,
      createdAt: true,
    });
    expect(Object.keys(result?.selfie ?? {})).not.toContain("storageKey");
  });

  it("asks only for the live selfie and for a handoff redeemed inside the waiting window", async () => {
    state.vendor = vendorWith();

    await readVerificationWatch("user_1");

    expect(state.args.where).toEqual({ ownerId: "user_1" });
    expect(state.args.select.documents.where).toEqual({ type: "SELFIE", deletedAt: null });
    expect(state.args.select.documents.take).toBe(1);
    expect(state.args.select.documents.orderBy).toEqual({ createdAt: "desc" });

    const handoffWhere = state.args.select.verificationHandoffs.where;
    expect(handoffWhere.redeemedAt).toEqual({ not: null });
    // A redemption from yesterday is not evidence that today's code worked.
    expect(handoffWhere.createdAt.gte.getTime()).toBeLessThanOrEqual(
      Date.now() - WATCH_GIVE_UP_AFTER_MS + 5_000,
    );
  });

  it("reports an empty selfie when the phone has not finished", async () => {
    state.vendor = vendorWith({ documents: [], verificationHandoffs: [] });

    await expect(readVerificationWatch("user_1")).resolves.toEqual({
      selfie: null,
      phoneOpened: false,
      frozen: false,
    });
  });

  it("has no answer at all for an account with no shop", async () => {
    state.vendor = null;

    await expect(readVerificationWatch("user_1")).resolves.toBeNull();
  });

  it("marks the wait over once the pack is in review", async () => {
    state.vendor = vendorWith({ verificationStatus: "PENDING_REVIEW" });

    const result = await readVerificationWatch("user_1");
    expect(result?.frozen).toBe(true);
  });

  it("marks a shop still in the application queue as frozen too", async () => {
    state.vendor = vendorWith({ status: "PENDING" });

    const result = await readVerificationWatch("user_1");
    expect(result?.frozen).toBe(true);
  });
});
