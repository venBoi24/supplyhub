// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- Fake Prisma facade; no database is contacted. */

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ db: {} as any }));

vi.mock("@/server/db/client", () => ({ getDatabase: () => state.db }));

import { loadAdminShipment } from "@/server/delivery/queries";

/**
 * The operator's shipment page may show that a completion code was verified, when it expires
 * and whether the buyer is bound — never the hash that would let the page's data become a
 * credential. This pins the actual query selection, so a widened select is caught here rather
 * than in review.
 */

let capturedSelect: any;

beforeEach(() => {
  capturedSelect = null;
  const db: any = {
    shipment: {
      findUnique: async (args: any) => {
        capturedSelect = args.select;
        return null;
      },
    },
  };
  state.db = db;
});

describe("admin shipment detail payload", () => {
  it("reports proof state without the stored OTP hash", async () => {
    await loadAdminShipment("shipment-1");

    const proofs = capturedSelect.proofs.select;
    expect(proofs).toMatchObject({
      type: true,
      otpVerifiedAt: true,
      otpExpiresAt: true,
      otpAttempts: true,
      recipientUserId: true,
    });
    expect(proofs).not.toHaveProperty("otpHash");
    expect(proofs).not.toHaveProperty("photoKey");
    expect(proofs).not.toHaveProperty("signatureKey");
  });

  it("includes the handover, fee, dispute and audit evidence the page renders", async () => {
    await loadAdminShipment("shipment-1");

    expect(capturedSelect.pickupConfirmations.select).toMatchObject({
      party: true,
      createdAt: true,
      actor: { select: { name: true, email: true } },
    });
    expect(capturedSelect.deliveryFeeRecord.select).toMatchObject({
      expectedFee: true,
      actualFee: true,
      transactionReference: true,
      confirmationStatus: true,
    });
    expect(capturedSelect.disputes.select).toMatchObject({
      party: true,
      status: true,
      reason: true,
      resolution: true,
    });
    expect(capturedSelect.statusHistory.select).toMatchObject({
      fromStatus: true,
      toStatus: true,
      actorRole: true,
    });
  });
});
