// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- Fake Prisma facade; no database is contacted. */

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ db: {} as any }));

vi.mock("@/server/db/client", () => ({ getDatabase: () => state.db }));

import { requestCompletionOtp } from "@/server/delivery/proofs";

/**
 * The completion code is the single proof of a finished delivery, so it may only exist after
 * the parcel physically arrived and the courier's fee collection is on record, and it is bound
 * to the order's buyer — never to a recipient the caller names. Premature requests are refused
 * on the server, not merely hidden in the UI.
 */

let fake: {
  shipment: any;
  createdProof: any;
  recentProofs: number;
  audits: any[];
};

function makeDb() {
  const db: any = {
    shipment: { findUnique: async () => fake.shipment },
    deliveryProof: {
      count: async () => fake.recentProofs,
      create: async (args: any) => {
        fake.createdProof = args.data;
        return { id: "proof-1", ...args.data };
      },
    },
    auditLog: { create: async (args: any) => fake.audits.push(args.data) },
    $transaction: async (callback: any) => callback(db),
  };
  return db;
}

function independentShipment(overrides: Record<string, unknown> = {}) {
  return {
    id: "shipment-1",
    status: "ARRIVED_AT_DESTINATION",
    providerType: "SUPPLYHUB_COURIER",
    order: { customerId: "user-buyer" },
    vendor: { ownerId: "user-seller" },
    assignments: [{ courier: { userId: "user-courier" }, company: null }],
    deliveryFeeRecord: { actualFee: "5000", collectionMethod: "CASH" },
    ...overrides,
  };
}

beforeEach(() => {
  fake = {
    shipment: independentShipment(),
    createdProof: null,
    recentProofs: 0,
    audits: [],
  };
  state.db = makeDb();
});

describe("completion code gating", () => {
  it("refuses an unknown shipment", async () => {
    fake.shipment = null;
    expect(await requestCompletionOtp("missing", "user-courier")).toEqual({
      ok: false,
      error: "not_found",
    });
  });

  it("refuses an actor with no relationship to the shipment", async () => {
    expect(await requestCompletionOtp("shipment-1", "user-stranger")).toEqual({
      ok: false,
      error: "forbidden",
    });
    expect(fake.createdProof).toBeNull();
  });

  it("refuses a code before the courier recorded arrival at the destination", async () => {
    fake.shipment = independentShipment({ status: "OUT_FOR_DELIVERY" });
    expect(await requestCompletionOtp("shipment-1", "user-courier")).toEqual({
      ok: false,
      error: "not_arrived",
    });
  });

  it("refuses a code while the fee collection is missing or incomplete", async () => {
    for (const fee of [
      null,
      { actualFee: null, collectionMethod: "CASH" },
      { actualFee: "5000", collectionMethod: null },
    ]) {
      fake.shipment = independentShipment({ deliveryFeeRecord: fee });
      expect(await requestCompletionOtp("shipment-1", "user-courier")).toEqual({
        ok: false,
        error: "fee_required",
      });
    }
    expect(fake.createdProof).toBeNull();
  });
});

describe("completion code binding", () => {
  it("binds the code to the order's buyer, not to a caller-supplied recipient", async () => {
    const result = await requestCompletionOtp("shipment-1", "user-courier");
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.recipientUserId).toBe("user-buyer");
    expect(fake.createdProof).toMatchObject({
      shipmentId: "shipment-1",
      type: "OTP",
      recipientUserId: "user-buyer",
      capturedById: "user-courier",
    });
  });

  it("stores only a salted hash, never the code itself", async () => {
    const result = await requestCompletionOtp("shipment-1", "user-courier");
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.otp).toMatch(/^\d{6}$/);
    expect(String(fake.createdProof.otpHash)).not.toContain(result.otp);
    expect(fake.createdProof.otpHash).toMatch(/^[a-f0-9]{32}:[a-f0-9]{64}$/);
    expect(fake.audits[0]).toMatchObject({ action: "DELIVERY_PROOF_RECORDED" });
  });

  it("keeps the seller-delivered flow: the owning shop asks once the parcel is out", async () => {
    fake.shipment = independentShipment({
      providerType: "SELLER",
      status: "OUT_FOR_DELIVERY",
      assignments: [],
      deliveryFeeRecord: null,
    });
    const result = await requestCompletionOtp("shipment-1", "user-seller");
    expect(result.ok).toBe(true);

    // A different shop may not ask for this delivery's completion code.
    expect(await requestCompletionOtp("shipment-1", "user-other-shop")).toEqual({
      ok: false,
      error: "forbidden",
    });
  });

  it("allows the store-pickup hand-off at READY_FOR_PICKUP and nowhere else", async () => {
    fake.shipment = independentShipment({
      providerType: "SELLER",
      deliveryMethod: "STORE_PICKUP",
      status: "READY_FOR_PICKUP",
      assignments: [],
      deliveryFeeRecord: null,
    });
    const result = await requestCompletionOtp("shipment-1", "user-seller");
    expect(result.ok).toBe(true);

    for (const status of ["PENDING", "PICKED_UP", "OUT_FOR_DELIVERY", "DELIVERED"]) {
      fake.shipment = independentShipment({
        providerType: "SELLER",
        deliveryMethod: "STORE_PICKUP",
        status,
        assignments: [],
        deliveryFeeRecord: null,
      });
      expect(await requestCompletionOtp("shipment-1", "user-seller")).toEqual({
        ok: false,
        error: "not_arrived",
      });
    }
  });

  it("rate-limits generation after five codes in an hour", async () => {
    fake.recentProofs = 5;
    expect(await requestCompletionOtp("shipment-1", "user-courier")).toEqual({
      ok: false,
      error: "rate_limited",
    });
    expect(fake.createdProof).toBeNull();
  });
});
