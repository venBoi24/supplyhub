// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- Fake Prisma facade; no database is contacted. */

import { readFileSync } from "node:fs";
import path from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { Prisma } from "@/generated/prisma/client";

const state = vi.hoisted(() => ({ db: {} as any }));

vi.mock("@/server/db/client", () => ({ getDatabase: () => state.db }));

import {
  FEE_AMOUNT_PATTERN,
  getDeliveryFeeView,
  normalizeFeeCollectionMethods,
  recordDeliveryFee,
  setFeeCollectionMethods,
} from "@/server/delivery/fees";

/**
 * Delivery fees are a record, never a payment. What is pinned here: the fee is recorded
 * between the buyer and the delivery person with no SupplyHub cut, only the courier on the
 * shipment may record it, and the only road to a CONFIRMED record runs through the buyer's
 * verified OTP proof — a forged or replayed confirmation is refused.
 */

let fake: {
  shipment: any;
  proof: any;
  feeRecord: any;
  profile: any;
  createdFee: any;
  feeUpdates: any[];
  profileUpdates: any[];
  audits: any[];
  uniqueViolationOnCreate: boolean;
};

function makeDb() {
  const db: any = {
    shipment: {
      findUnique: async () => fake.shipment,
    },
    deliveryProof: {
      findUnique: async () => fake.proof,
    },
    deliveryFeeRecord: {
      findUnique: async () => fake.feeRecord,
      create: async (args: any) => {
        if (fake.uniqueViolationOnCreate) {
          throw new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
            code: "P2002",
            clientVersion: "7.10.1",
          });
        }
        fake.createdFee = args.data;
        return { id: "fee-1", ...args.data };
      },
      update: async (args: any) => {
        fake.feeUpdates.push(args);
        return { id: args.where.id, ...args.data };
      },
    },
    courierProfile: {
      findUnique: async () => fake.profile,
      update: async (args: any) => {
        fake.profileUpdates.push(args);
        return fake.profile;
      },
    },
    auditLog: { create: async (args: any) => fake.audits.push(args.data) },
    $transaction: async (callback: any) => callback(db),
  };
  return db;
}

beforeEach(() => {
  fake = {
    shipment: {
      id: "shipment-1",
      deliveryFee: "5000",
      currency: "TZS",
      assignments: [{ courierId: "courier-1" }],
    },
    proof: null,
    feeRecord: null,
    profile: { userId: "user-courier", feeCollectionMethods: [] },
    createdFee: null,
    feeUpdates: [],
    profileUpdates: [],
    audits: [],
    uniqueViolationOnCreate: false,
  };
  state.db = makeDb();
});

describe("collection methods", () => {
  it("accepts known methods, collapses duplicates, refuses unknowns and empties", () => {
    expect(normalizeFeeCollectionMethods(["CASH", "MOBILE_MONEY"])).toEqual([
      "CASH",
      "MOBILE_MONEY",
    ]);
    expect(normalizeFeeCollectionMethods(["CASH", "CASH"])).toEqual(["CASH"]);
    expect(normalizeFeeCollectionMethods([])).toBeNull();
    expect(normalizeFeeCollectionMethods(["CASH", "CARD"])).toBeNull();
  });

  it("lets only the courier state their own methods", async () => {
    expect(await setFeeCollectionMethods("courier-1", "someone-else", ["CASH"])).toEqual({
      ok: false,
      error: "forbidden",
    });
    expect(
      await setFeeCollectionMethods("courier-1", "user-courier", ["CASH", "MOBILE_MONEY"]),
    ).toEqual({
      ok: true,
    });
    expect(fake.profileUpdates[0]).toEqual({
      where: { id: "courier-1" },
      data: { feeCollectionMethods: ["CASH", "MOBILE_MONEY"] },
    });
  });
});

describe("recording the fee", () => {
  it("records what was actually paid, pending the buyer's confirmation", async () => {
    const result = await recordDeliveryFee({
      actorId: "user-courier",
      courierId: "courier-1",
      shipmentId: "shipment-1",
      actualFee: "5500.50",
      collectionMethod: "CASH",
    });
    expect(result).toEqual({ ok: true, feeRecordId: "fee-1" });

    expect(fake.createdFee).toMatchObject({
      shipmentId: "shipment-1",
      courierId: "courier-1",
      expectedFee: "5000",
      currency: "TZS",
      actualFee: "5500.50",
      collectionMethod: "CASH",
      confirmationStatus: "PENDING",
      confirmedAt: null,
      otpProofId: null,
    });
    expect(fake.audits[0]).toMatchObject({ action: "DELIVERY_FEE_RECORDED" });
  });

  it("refuses a courier who is not on the shipment", async () => {
    expect(
      await recordDeliveryFee({
        actorId: "user-other",
        courierId: "courier-2",
        shipmentId: "shipment-1",
        actualFee: "1",
        collectionMethod: "CASH",
      }),
    ).toEqual({ ok: false, error: "not_owner" });

    fake.shipment = null;
    expect(
      await recordDeliveryFee({
        actorId: "user-courier",
        courierId: "courier-1",
        shipmentId: "shipment-404",
        actualFee: "1",
        collectionMethod: "CASH",
      }),
    ).toEqual({ ok: false, error: "shipment_not_found" });
    expect(fake.createdFee).toBeNull();
  });

  it("confirms only against the buyer's verified OTP proof for this shipment", async () => {
    // A proof that belongs to another shipment is a forged confirmation.
    fake.proof = { shipmentId: "shipment-2", otpVerifiedAt: new Date() };
    expect(
      await recordDeliveryFee({
        actorId: "user-courier",
        courierId: "courier-1",
        shipmentId: "shipment-1",
        actualFee: "5000",
        collectionMethod: "CASH",
        otpProofId: "proof-1",
      }),
    ).toEqual({ ok: false, error: "proof_required" });

    // An unverified proof is not the buyer's confirmation.
    fake.proof = { shipmentId: "shipment-1", otpVerifiedAt: null };
    expect(
      await recordDeliveryFee({
        actorId: "user-courier",
        courierId: "courier-1",
        shipmentId: "shipment-1",
        actualFee: "5000",
        collectionMethod: "CASH",
        otpProofId: "proof-1",
      }),
    ).toEqual({ ok: false, error: "proof_required" });

    fake.proof = null;
    expect(
      await recordDeliveryFee({
        actorId: "user-courier",
        courierId: "courier-1",
        shipmentId: "shipment-1",
        actualFee: "5000",
        collectionMethod: "CASH",
        otpProofId: "proof-1",
      }),
    ).toEqual({ ok: false, error: "proof_required" });
    expect(fake.createdFee).toBeNull();
  });

  it("links the confirmed record to the exact proof row", async () => {
    fake.proof = { shipmentId: "shipment-1", otpVerifiedAt: new Date("2026-12-12T09:00:00Z") };
    const result = await recordDeliveryFee({
      actorId: "user-courier",
      courierId: "courier-1",
      shipmentId: "shipment-1",
      actualFee: "5000",
      collectionMethod: "MOBILE_MONEY",
      otpProofId: "proof-1",
    });
    expect(result).toEqual({ ok: true, feeRecordId: "fee-1" });
    expect(fake.createdFee).toMatchObject({
      confirmationStatus: "CONFIRMED",
      confirmedAt: expect.any(Date),
      otpProofId: "proof-1",
    });
    expect(fake.audits[0]).toMatchObject({ action: "DELIVERY_FEE_CONFIRMED" });
  });

  it("refuses to touch a confirmed record or open a second one", async () => {
    fake.feeRecord = { id: "fee-1", confirmationStatus: "CONFIRMED" };
    expect(
      await recordDeliveryFee({
        actorId: "user-courier",
        courierId: "courier-1",
        shipmentId: "shipment-1",
        actualFee: "1",
        collectionMethod: "CASH",
      }),
    ).toEqual({ ok: false, error: "fee_already_confirmed" });
    expect(fake.feeUpdates).toHaveLength(0);

    // The unique proof link turns a replayed confirmation race into the same refusal.
    fake.feeRecord = null;
    fake.proof = { shipmentId: "shipment-1", otpVerifiedAt: new Date() };
    fake.uniqueViolationOnCreate = true;
    expect(
      await recordDeliveryFee({
        actorId: "user-courier",
        courierId: "courier-1",
        shipmentId: "shipment-1",
        actualFee: "1",
        collectionMethod: "CASH",
        otpProofId: "proof-1",
      }),
    ).toEqual({ ok: false, error: "fee_already_confirmed" });
  });

  it("updates an undecided record in place instead of duplicating it", async () => {
    fake.feeRecord = { id: "fee-1", confirmationStatus: "PENDING" };
    const result = await recordDeliveryFee({
      actorId: "user-courier",
      courierId: "courier-1",
      shipmentId: "shipment-1",
      actualFee: "6000",
      collectionMethod: "CASH",
    });
    expect(result).toEqual({ ok: true, feeRecordId: "fee-1" });
    expect(fake.createdFee).toBeNull();
    expect(fake.feeUpdates[0]).toMatchObject({
      where: { id: "fee-1" },
      data: { actualFee: "6000", confirmationStatus: "PENDING" },
    });
  });

  it("takes the fee amount as a plain decimal string, never a float", () => {
    expect(FEE_AMOUNT_PATTERN.test("5000")).toBe(true);
    expect(FEE_AMOUNT_PATTERN.test("5000.50")).toBe(true);
    expect(FEE_AMOUNT_PATTERN.test("5000.5")).toBe(true);
    expect(FEE_AMOUNT_PATTERN.test("5000.555")).toBe(false);
    expect(FEE_AMOUNT_PATTERN.test("-1")).toBe(false);
    expect(FEE_AMOUNT_PATTERN.test("1e4")).toBe(false);
    expect(FEE_AMOUNT_PATTERN.test("")).toBe(false);
  });
});

describe("what the buyer is shown", () => {
  it("shows the expected fee and the courier's own collection methods", async () => {
    fake.shipment = {
      id: "shipment-1",
      deliveryFee: "5000",
      currency: "TZS",
      assignments: [{ courier: { feeCollectionMethods: ["CASH", "MOBILE_MONEY"] } }],
      deliveryFeeRecord: {
        actualFee: "5500",
        collectionMethod: "CASH",
        confirmationStatus: "PENDING",
      },
    };
    expect(await getDeliveryFeeView("shipment-1")).toEqual({
      expectedFee: "5000",
      currency: "TZS",
      collectionMethods: ["CASH", "MOBILE_MONEY"],
      actualFee: "5500",
      collectionMethod: "CASH",
      confirmed: false,
    });

    fake.shipment = null;
    expect(await getDeliveryFeeView("shipment-404")).toBeNull();
  });
});

describe("the fee stays out of SupplyHub's money path", () => {
  it("has no payment-provider, settlement or commission coupling", () => {
    const source = readFileSync(
      path.join(process.cwd(), "src", "server", "delivery", "fees.ts"),
      "utf8",
    );
    // The module records facts about a direct buyer → courier payment. It must never
    // import a payment provider or anything that could move, settle or cut fee funds.
    const imports = source.split("\n").filter((line) => line.startsWith("import "));
    expect(imports.length).toBeGreaterThan(0);
    for (const line of imports) {
      for (const forbidden of ["lynxpay", "payment", "commission", "billing", "payout", "stripe"]) {
        expect(line.toLowerCase()).not.toContain(forbidden);
      }
    }
  });
});
