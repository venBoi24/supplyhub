// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Identity decision alerts, exercised against an in-memory stand-in for the
 * database. Nothing here touches a real connection.
 */
const state: {
  document: Record<string, unknown> | null;
  notifications: Record<string, unknown>[];
  updates: Record<string, unknown>[];
} = { document: null, notifications: [], updates: [] };

vi.mock("@/server/db/client", () => ({
  getDatabase: () => ({
    courierDocument: {
      findUnique: async () => state.document,
      update: async (args: Record<string, unknown>) => {
        state.updates.push(args);
        return state.document;
      },
    },
    $transaction: async (run: (tx: unknown) => Promise<unknown>) =>
      run({
        courierDocument: {
          update: async (args: Record<string, unknown>) => {
            state.updates.push(args);
            return state.document;
          },
        },
      }),
  }),
}));

vi.mock("@/server/delivery/notifications", () => ({
  notifyUser: async (input: Record<string, unknown>) => {
    state.notifications.push(input);
  },
  notifyMany: async () => {},
  notifyAdmins: async () => {},
}));

vi.mock("@/server/delivery/audit", () => ({
  auditDelivery: async () => {},
}));

import { reviewDocument } from "@/server/delivery/documents";

const courierDocument = () => ({
  id: "document-1",
  type: "SELFIE",
  status: "PENDING",
  courierApplicationId: "application-1",
  courierApplication: { id: "application-1", courier: { userId: "courier-user-1" } },
});

beforeEach(() => {
  state.document = courierDocument();
  state.notifications = [];
  state.updates = [];
});

describe("identity decision notifications", () => {
  it("tells the courier when a capture is rejected, with the explanation", async () => {
    const result = await reviewDocument("document-1", "admin-1", "REJECTED", "face not visible");

    expect(result).toEqual({ ok: true });
    expect(state.notifications).toHaveLength(1);
    expect(state.notifications[0]).toMatchObject({
      userId: "courier-user-1",
      type: "courier_document_rejected",
      titleKey: "delivery.notifications.courierDocumentRejected.title",
      bodyKey: "delivery.notifications.courierDocumentRejected.body",
      dedupeKey: "courier-document:document-1:REJECTED",
      data: {
        documentId: "document-1",
        applicationId: "application-1",
        documentType: "SELFIE",
        decision: "REJECTED",
        note: "face not visible",
      },
    });
    expect(state.notifications[0]?.data).toMatchObject({
      reviewedAt: expect.any(String),
    });
  });

  it("names its own copy for a resubmission request", async () => {
    await reviewDocument("document-1", "admin-1", "RESUBMISSION_REQUIRED", "image is cropped");

    expect(state.notifications[0]).toMatchObject({
      type: "courier_document_resubmission_required",
      titleKey: "delivery.notifications.courierDocumentResubmissionRequired.title",
      dedupeKey: "courier-document:document-1:RESUBMISSION_REQUIRED",
    });
  });

  it("announces an approval without inventing an explanation", async () => {
    await reviewDocument("document-1", "admin-1", "APPROVED");

    expect(state.notifications[0]).toMatchObject({
      type: "courier_document_approved",
      titleKey: "delivery.notifications.courierDocumentApproved.title",
    });
    expect(state.notifications[0]?.data).not.toHaveProperty("note");
  });

  it("carries no link into private document storage", async () => {
    await reviewDocument("document-1", "admin-1", "REJECTED", "unreadable");

    const payload = JSON.stringify(state.notifications[0]);
    expect(payload).not.toContain("http");
    expect(payload).not.toContain("courier-documents/");
  });

  it("gives a retried decision the same dedupe key so it is stored once", async () => {
    await reviewDocument("document-1", "admin-1", "REJECTED", "face not visible");
    await reviewDocument("document-1", "admin-1", "REJECTED", "face not visible");

    // `notifications.dedupe_key` is unique, so the second insert is skipped and
    // the courier is not told twice about one decision.
    expect(state.notifications.map((entry) => entry.dedupeKey)).toEqual([
      "courier-document:document-1:REJECTED",
      "courier-document:document-1:REJECTED",
    ]);
  });

  it("stays audible when the administrator changes the decision", async () => {
    await reviewDocument("document-1", "admin-1", "REJECTED", "face not visible");
    await reviewDocument("document-1", "admin-1", "APPROVED");

    expect(state.notifications.map((entry) => entry.dedupeKey)).toEqual([
      "courier-document:document-1:REJECTED",
      "courier-document:document-1:APPROVED",
    ]);
  });

  it("notifies nobody when the reason a rejection needs is missing", async () => {
    const result = await reviewDocument("document-1", "admin-1", "REJECTED", "   ");

    expect(result).toEqual({ ok: false, error: "reason_required" });
    expect(state.updates).toEqual([]);
    expect(state.notifications).toEqual([]);
  });

  it("notifies nobody when the document does not exist", async () => {
    state.document = null;

    const result = await reviewDocument("missing", "admin-1", "APPROVED");

    expect(result).toEqual({ ok: false, error: "not_found" });
    expect(state.notifications).toEqual([]);
  });

  it("leaves a document with no courier application to the audit log alone", async () => {
    state.document = {
      id: "document-2",
      type: "BUSINESS_LICENCE",
      status: "PENDING",
      courierApplicationId: null,
      courierApplication: null,
    };

    const result = await reviewDocument("document-2", "admin-1", "APPROVED");

    expect(result).toEqual({ ok: true });
    expect(state.notifications).toEqual([]);
  });
});
