// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The server-side gate that opens a seller's studio.
 *
 * A review page can advertise whatever it likes; what decides whether a shop opens is this action.
 * It used to ask "are there any undecided captures?", which meant an administrator who had already
 * approved each photograph on its own card could no longer approve the application at all. The gate
 * now asks the same question the page asks — is every mandatory slot answered by a live capture that
 * nobody refused? — and these tests pin both halves: the approval the deadlock used to block, and the
 * refusals that still have to happen.
 */

const VENDOR_ID = "ef642676-f236-4171-b126-14bdcb16b535";
const OWNER_ID = "7c952eb6-cce7-498a-b23d-14c2b9f41e42";
const ADMIN_ID = "admin-1";

interface DocFixture {
  id: string;
  type: string;
  contentType: string;
  status: string;
  createdAt: Date;
}

const state = vi.hoisted(() => ({
  vendor: null as { id: string; ownerId: string; status: string; documents: unknown[] } | null,
  vendorWrites: [] as Record<string, unknown>[],
  roleWrites: [] as Record<string, unknown>[],
  decisions: [] as string[],
  audits: [] as Record<string, unknown>[],
  notifications: [] as Record<string, unknown>[],
}));

function capture(id: string, type: string, status = "PENDING"): DocFixture {
  return {
    id,
    type,
    contentType: "image/jpeg",
    status,
    createdAt: new Date("2026-12-08T07:00:00Z"),
  };
}

/** The complete pack, in whatever state each capture was left in. */
function fullPack(status = "PENDING"): DocFixture[] {
  return [
    capture("doc-front", "NATIONAL_ID_FRONT", status),
    capture("doc-back", "NATIONAL_ID_BACK", status),
    capture("doc-licence", "BUSINESS_LICENCE", status),
    capture("doc-selfie", "SELFIE", status),
  ];
}

function queuedVendor(documents: DocFixture[], status = "PENDING") {
  state.vendor = { id: VENDOR_ID, ownerId: OWNER_ID, status, documents };
}

vi.mock("@/server/auth/session", () => ({
  getSessionActor: async () => ({ id: ADMIN_ID, role: "ADMIN", status: "ACTIVE" }),
}));

vi.mock("@/server/auth/policies", () => ({
  canReviewVendorApplication: () => true,
}));

// Every message in this file is asserted by key, so a changed sentence cannot quietly change a test.
vi.mock("@/i18n/server", () => ({
  getServerI18n: async () => ({
    t: (key: string) => key,
    locale: "en",
    dir: "ltr",
    formatDate: (value: Date) => new Date(value).toISOString(),
  }),
}));

vi.mock("@/lib/logging/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock("@/server/delivery/notifications", () => ({
  notifyUser: async (input: Record<string, unknown>) => {
    state.notifications.push(input);
  },
}));

vi.mock("@/server/audit/audit-log", () => ({
  recordAuditEvent: async (_tx: unknown, input: Record<string, unknown>) => {
    state.audits.push(input);
  },
}));

vi.mock("@/server/vendors/documents", () => ({
  decidePendingVendorDocuments: async (
    _tx: unknown,
    _vendorId: string,
    decision: string,
  ): Promise<void> => {
    state.decisions.push(decision);
  },
  requestVendorResubmission: async () => ({ ok: true, documentCount: 0, ownerId: OWNER_ID }),
  reviewVendorDocument: async () => ({ ok: true }),
}));

vi.mock("@/server/db/client", () => ({
  getDatabase: () => ({
    vendor: {
      findUnique: async () => state.vendor ?? null,
      updateMany: async ({ data }: { data: Record<string, unknown> }) => {
        state.vendorWrites.push(data);
        return { count: 1 };
      },
    },
    user: {
      updateMany: async ({ data }: { data: Record<string, unknown> }) => {
        state.roleWrites.push(data);
        return { count: 1 };
      },
    },
    $transaction: async (callback: (tx: unknown) => Promise<unknown>) =>
      callback({
        vendor: {
          updateMany: async ({ data }: { data: Record<string, unknown> }) => {
            state.vendorWrites.push(data);
            return { count: 1 };
          },
        },
        user: {
          updateMany: async ({ data }: { data: Record<string, unknown> }) => {
            state.roleWrites.push(data);
            return { count: 1 };
          },
        },
      }),
  }),
}));

vi.mock("next/cache", () => ({
  revalidatePath: () => {},
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));

import { reviewVendorApplicationAction } from "@/features/vendors/actions";
import { initialFormState } from "@/features/identity/form-state";

async function decide(decision: "approve" | "reject", note = "") {
  const form = new FormData();
  form.set("vendorId", VENDOR_ID);
  form.set("decision", decision);
  if (note) form.set("note", note);

  return reviewVendorApplicationAction(initialFormState, form);
}

/** The action answers success with a redirect, so the outcome is read from the thrown redirect URL. */
async function redirectUrl(decision: "approve" | "reject", note = "") {
  try {
    await decide(decision, note);
  } catch (error) {
    return String(error instanceof Error ? error.message : error).replace("redirect:", "");
  }

  throw new Error(`expected a redirect, got a returned state for "${decision}"`);
}

beforeEach(() => {
  state.vendor = null;
  state.vendorWrites = [];
  state.roleWrites = [];
  state.decisions = [];
  state.audits = [];
  state.notifications = [];
});

describe("reviewVendorApplicationAction", () => {
  it("opens the studio for a pack whose captures were each approved first", async () => {
    queuedVendor(fullPack("APPROVED"));

    await expect(redirectUrl("approve")).resolves.toContain(
      `/admin/vendors/${VENDOR_ID}?reviewed=approved`,
    );
    expect(state.vendorWrites[0]).toMatchObject({ status: "APPROVED" });
    expect(state.roleWrites).toHaveLength(1);
    expect(state.decisions).toEqual(["APPROVED"]);
    expect(state.audits[0]).toMatchObject({ actorId: ADMIN_ID, action: "VENDOR_APPROVED" });
    expect(state.notifications[0]).toMatchObject({ userId: OWNER_ID });
  });

  it("still opens the studio for a pack waiting for its first decision", async () => {
    queuedVendor(fullPack("PENDING"));

    await expect(redirectUrl("approve")).resolves.toContain("reviewed=approved");
    expect(state.decisions).toEqual(["APPROVED"]);
  });

  it("refuses an application with nothing on file", async () => {
    queuedVendor([]);

    await expect(decide("approve")).resolves.toEqual({
      status: "error",
      message: "admin.errors.noVerificationDocuments",
    });
    expect(state.vendorWrites).toHaveLength(0);
  });

  it("refuses a pack that never took one of the mandatory captures", async () => {
    queuedVendor(fullPack("APPROVED").filter((document) => document.type !== "SELFIE"));

    await expect(decide("approve")).resolves.toEqual({
      status: "error",
      message: "admin.errors.approvalSetIncomplete",
    });
    expect(state.vendorWrites).toHaveLength(0);
    expect(state.audits).toHaveLength(0);
  });

  it("refuses a pack whose newest capture an administrator refused", async () => {
    queuedVendor(
      fullPack("APPROVED").map((document) =>
        document.type === "SELFIE" ? { ...document, status: "REJECTED" } : document,
      ),
    );

    await expect(decide("approve")).resolves.toEqual({
      status: "error",
      message: "admin.errors.approvalSetNeedsAttention",
    });
    expect(state.vendorWrites).toHaveLength(0);
  });

  it("rejects an application without needing a complete pack first", async () => {
    queuedVendor([]);

    await expect(
      redirectUrl("reject", "The documents do not match this business."),
    ).resolves.toContain("reviewed=rejected");
    expect(state.vendorWrites[0]).toMatchObject({ status: "REJECTED" });
    expect(state.roleWrites).toHaveLength(0);
    expect(state.decisions).toEqual(["REJECTED"]);
  });

  it("refuses to answer an application that has already been answered", async () => {
    queuedVendor(fullPack("APPROVED"), "APPROVED");

    await expect(decide("approve")).resolves.toEqual({
      status: "error",
      message: "admin.errors.applicationAlreadyReviewed",
    });
    expect(state.vendorWrites).toHaveLength(0);
  });
});
