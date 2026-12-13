// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- The acceptance writer is exercised against an in-memory Prisma facade; no database is contacted. */

import { beforeEach, describe, expect, it, vi } from "vitest";

import { Prisma } from "@/generated/prisma/client";

const state = vi.hoisted(() => ({
  documents: [
    {
      code: "TERMS_OF_SERVICE",
      slug: "terms-of-service",
      title: "General Terms of Service",
      labelKey: "footer.legalTerms",
      version: "1.0",
      status: "PUBLISHED",
      fingerprint: "f".repeat(64),
      appliesTo: ["BUYER", "SELLER", "SELLER_MANAGED_AGENT", "INDEPENDENT_AGENT"],
    },
    {
      code: "BUYER_TERMS",
      slug: "buyer-terms",
      title: "Buyer Terms",
      labelKey: "footer.legalBuyerTerms",
      version: "1.0",
      status: "PUBLISHED",
      fingerprint: "a".repeat(64),
      appliesTo: ["BUYER"],
    },
    {
      code: "SELLER_AGREEMENT",
      slug: "seller-agreement",
      title: "Seller Agreement",
      labelKey: "footer.legalSellerAgreement",
      version: "1.0",
      status: "DRAFT_UNPUBLISHED",
      fingerprint: "b".repeat(64),
      appliesTo: ["SELLER"],
    },
  ],
  rows: [] as any[],
  audit: [] as any[],
  fail: null as null | ((row: any) => unknown),
  dbFail: false,
  tx: null as any,
}));

vi.mock("@/content/legal/registry", () => ({
  legalDocuments: state.documents,
  fingerprintLabel: (fingerprint: string) => fingerprint.slice(0, 12),
}));

vi.mock("@/server/audit/audit-log", () => ({
  recordAuditEvent: async (_client: unknown, input: any) => {
    state.audit.push(input);
  },
}));

vi.mock("@/server/db/client", () => ({
  getDatabase: () => ({
    $transaction: async (operation: (tx: any) => Promise<unknown>) => {
      if (state.dbFail) throw new Error("audit_write_failed");

      return operation(state.tx);
    },
  }),
}));

import {
  LegalAcceptanceConflictError,
  LegalAcceptanceImmutableError,
  LEGAL_ACCEPTANCE_MAX_ATTEMPTS,
  recordAcceptanceDecline,
  recordLegalAcceptanceDecline,
  recordLegalAcceptances,
  recordRegistrationAcceptance,
  runLegalAcceptanceTransaction,
} from "@/server/legal/acceptance";

/** The subject's own rows, read through the same transaction the write happens in. */
function makeTransaction() {
  const transaction: any = {
    legalAcceptance: {
      findMany: vi.fn(async ({ where }: any) =>
        state.rows.filter(
          (row) =>
            row.subjectReference === where.subjectReference &&
            row.roleAtAcceptance === where.roleAtAcceptance &&
            where.documentCode.in.includes(row.documentCode),
        ),
      ),
      create: vi.fn(async ({ data }: any) => {
        if (state.fail) {
          const thrown = state.fail(data);
          if (thrown) throw thrown;
        }

        const row = { id: `la-${state.rows.length + 1}`, ...data };
        state.rows.push(row);

        return row;
      }),
      update: vi.fn(async () => {
        throw new Error("legal_acceptances_immutable");
      }),
      updateMany: vi.fn(async () => {
        throw new Error("legal_acceptances_immutable");
      }),
      delete: vi.fn(async () => {
        throw new Error("legal_acceptances_immutable");
      }),
      deleteMany: vi.fn(async () => {
        throw new Error("legal_acceptances_immutable");
      }),
      upsert: vi.fn(async () => {
        throw new Error("legal_acceptances_upsert_forbidden");
      }),
    },
  };

  return transaction;
}

const buyerInput = {
  subjectReference: "user-1",
  roleAtAcceptance: "BUYER" as const,
  source: "BUYER_SIGN_UP" as const,
  locale: "sw",
  acceptedAt: new Date("2026-12-11T09:00:00.000Z"),
};

function knownError(code: string, message = "guardrail") {
  return new Prisma.PrismaClientKnownRequestError(message, { code, clientVersion: "6.0.0" });
}

/** The fixture documents, addressed by the code the registry would use rather than by position. */
function doc(code: string) {
  const document = state.documents.find((entry) => entry.code === code);
  if (!document) throw new Error(`the fixture must carry ${code}`);

  return document;
}

beforeEach(() => {
  state.rows = [];
  state.audit = [];
  state.fail = null;
  for (const document of state.documents) {
    document.version = "1.0";
  }
  doc("TERMS_OF_SERVICE").status = "PUBLISHED";
  doc("BUYER_TERMS").status = "PUBLISHED";
  doc("SELLER_AGREEMENT").status = "DRAFT_UNPUBLISHED";
});

describe("recordLegalAcceptances", () => {
  it("queries nothing while no document in the capacity is published", async () => {
    // The whole feature ships behind this gate: an unpublished pack neither writes nor reads the
    // evidence table, so the application behaves as it did before the storage change exists.
    doc("TERMS_OF_SERVICE").status = "DRAFT_UNPUBLISHED";
    doc("BUYER_TERMS").status = "DRAFT_UNPUBLISHED";
    const transaction = makeTransaction();

    const outcomes = await recordLegalAcceptances(transaction, buyerInput);

    expect(transaction.legalAcceptance.findMany).not.toHaveBeenCalled();
    expect(transaction.legalAcceptance.create).not.toHaveBeenCalled();
    expect(outcomes.map((outcome) => outcome.reason)).toEqual(["not_published", "not_published"]);
    expect(state.audit).toEqual([]);
  });

  it("refuses a draft even when the same capacity also holds a published document", async () => {
    doc("BUYER_TERMS").status = "DRAFT_UNPUBLISHED";
    const transaction = makeTransaction();

    const outcomes = await recordLegalAcceptances(transaction, buyerInput);

    expect(outcomes).toEqual([
      { documentCode: "BUYER_TERMS", status: "skipped", reason: "not_published" },
      { documentCode: "TERMS_OF_SERVICE", status: "recorded" },
    ]);
    expect(state.rows.map((row) => row.documentCode)).toEqual(["TERMS_OF_SERVICE"]);
  });

  it("stores only server-derived values on each row", async () => {
    const transaction = makeTransaction();

    await recordLegalAcceptances(transaction, buyerInput);

    expect(state.rows).toEqual([
      expect.objectContaining({
        subjectReference: "user-1",
        roleAtAcceptance: "BUYER",
        documentCode: "BUYER_TERMS",
        documentVersion: "1.0",
        documentFingerprint: "a".repeat(64),
        locale: "sw",
        source: "BUYER_SIGN_UP",
        acceptedAt: new Date("2026-12-11T09:00:00.000Z"),
      }),
      expect.objectContaining({ documentCode: "TERMS_OF_SERVICE" }),
    ]);
  });

  it("writes one audit event per acceptance on the same client", async () => {
    const transaction = makeTransaction();

    await recordLegalAcceptances(transaction, buyerInput);

    expect(state.audit).toHaveLength(2);
    expect(state.audit.map((event) => event.action).sort()).toEqual([
      "LEGAL_DOCUMENT_ACCEPTED",
      "LEGAL_DOCUMENT_ACCEPTED",
    ]);
    expect(state.audit[0]).toMatchObject({
      actorId: "user-1",
      targetType: "legal_acceptance",
      metadata: { code: "BUYER_TERMS", locale: "sw", source: "BUYER_SIGN_UP" },
    });
    expect(state.audit[0].targetId).toBe("la-1");
    expect(state.audit.every((event) => event.action === "LEGAL_DOCUMENT_ACCEPTED")).toBe(true);
  });

  it("is idempotent: a held version is recognised and left untouched", async () => {
    state.rows.push({
      id: "la-existing",
      subjectReference: "user-1",
      roleAtAcceptance: "BUYER",
      documentCode: "TERMS_OF_SERVICE",
      documentVersion: "1.0",
    });
    const transaction = makeTransaction();

    const outcomes = await recordLegalAcceptances(transaction, buyerInput);

    expect(outcomes.find((outcome) => outcome.documentCode === "TERMS_OF_SERVICE")).toEqual({
      documentCode: "TERMS_OF_SERVICE",
      status: "alreadyRecorded",
    });
    expect(transaction.legalAcceptance.create.mock.calls.length).toBe(1);
    expect(state.rows).toHaveLength(2);
    expect(state.audit).toHaveLength(1);
  });

  it("treats a republished document as a new act without disturbing the old record", async () => {
    state.rows.push({
      id: "la-old",
      subjectReference: "user-1",
      roleAtAcceptance: "BUYER",
      documentCode: "TERMS_OF_SERVICE",
      documentVersion: "1.0",
    });
    doc("TERMS_OF_SERVICE").version = "1.1";
    const transaction = makeTransaction();

    const outcomes = await recordLegalAcceptances(transaction, buyerInput);

    expect(outcomes.find((outcome) => outcome.documentCode === "TERMS_OF_SERVICE")).toEqual({
      documentCode: "TERMS_OF_SERVICE",
      status: "recorded",
    });
    expect(state.rows[2]).toMatchObject({ documentVersion: "1.1" });
    expect(state.rows[0]).toMatchObject({ id: "la-old", documentVersion: "1.0" });
  });

  it("only ever inserts", async () => {
    const transaction = makeTransaction();

    await recordLegalAcceptances(transaction, buyerInput);

    expect(transaction.legalAcceptance.upsert).not.toHaveBeenCalled();
    expect(transaction.legalAcceptance.update).not.toHaveBeenCalled();
    expect(transaction.legalAcceptance.updateMany).not.toHaveBeenCalled();
    expect(transaction.legalAcceptance.delete).not.toHaveBeenCalled();
    expect(transaction.legalAcceptance.deleteMany).not.toHaveBeenCalled();
  });

  it("surfaces a unique-key collision as a conflict the caller must re-run", async () => {
    state.fail = (row) => (row.documentCode === "BUYER_TERMS" ? knownError("P2002") : null);
    const transaction = makeTransaction();

    const error = await recordLegalAcceptances(transaction, buyerInput).catch((thrown) => thrown);

    expect(error).toBeInstanceOf(LegalAcceptanceConflictError);
    expect(error).toMatchObject({
      reason: "duplicate",
      retriable: true,
      message: "legal_acceptance_duplicate",
    });
    expect(state.audit).toEqual([]);
  });

  it("surfaces the subject guardrail as an unknown-subject conflict", async () => {
    state.fail = () => knownError("P2003", "legal_acceptances_unknown_subject");

    const error = await recordLegalAcceptances(makeTransaction(), buyerInput).catch(
      (thrown) => thrown,
    );

    expect(error).toMatchObject({ reason: "unknown_subject", documentCode: "BUYER_TERMS" });
  });

  it("surfaces a mutation against the evidence table as an implementation defect, not a user state", async () => {
    state.fail = () => knownError("P2003", "legal_acceptances_immutable");

    const error = await recordLegalAcceptances(makeTransaction(), buyerInput).catch(
      (thrown) => thrown,
    );

    expect(error).toBeInstanceOf(LegalAcceptanceImmutableError);
  });

  it("surfaces a serialization failure as a retriable conflict", async () => {
    state.fail = () => knownError("P2034", "could not serialize access due to concurrent update");

    const error = await recordLegalAcceptances(makeTransaction(), buyerInput).catch(
      (thrown) => thrown,
    );

    expect(error).toMatchObject({ reason: "serialization", retriable: true });
  });

  it("ignores a document code outside the capacity's own set", async () => {
    const transaction = makeTransaction();

    const outcomes = await recordLegalAcceptances(transaction, {
      ...buyerInput,
      documentCodes: ["TERMS_OF_SERVICE", "SELLER_AGREEMENT", "MADE_UP_DOCUMENT"],
    });

    expect(outcomes.map((outcome) => outcome.documentCode)).toEqual(["TERMS_OF_SERVICE"]);
    expect(state.rows).toHaveLength(1);
  });
});

describe("recordRegistrationAcceptance", () => {
  it("records nothing for a submission that carries no affirmation", async () => {
    const transaction = makeTransaction();

    const outcomes = await recordRegistrationAcceptance(transaction, {
      subjectReference: "user-1",
      flow: "BUYER_SIGN_UP",
      locale: "en",
      acceptedAt: new Date(),
      affirmed: false,
    });

    expect(outcomes).toEqual([]);
    expect(transaction.legalAcceptance.findMany).not.toHaveBeenCalled();
    expect(state.audit).toEqual([]);
  });

  it("derives the capacity from the flow rather than the caller", async () => {
    const transaction = makeTransaction();

    await recordRegistrationAcceptance(transaction, {
      subjectReference: "vendor-user-1",
      flow: "SELLER_SIGN_UP",
      locale: "en",
      acceptedAt: new Date(),
      links: { vendorId: "vendor-1" },
      affirmed: true,
    });

    // The seller set is the terms of service only here: the seller agreement is still a draft, and a
    // buyer's terms never bind a seller.
    expect(state.rows.map((row) => row.documentCode)).toEqual(["TERMS_OF_SERVICE"]);
    expect(state.rows[0].roleAtAcceptance).toBe("SELLER");
    expect(state.rows[0].source).toBe("SELLER_SIGN_UP");
  });

  it("refuses a seller capacity with no vendor row behind it", async () => {
    const error = await recordRegistrationAcceptance(makeTransaction(), {
      subjectReference: "user-1",
      flow: "SELLER_SIGN_UP",
      locale: "en",
      acceptedAt: new Date(),
      links: { vendorId: null },
      affirmed: true,
    }).catch((thrown) => thrown);

    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe("seller-capacity-unverified");
    expect(state.rows).toEqual([]);
  });
});

describe("runLegalAcceptanceTransaction", () => {
  it("re-runs the whole operation after a conflict and commits once", async () => {
    const operation = vi
      .fn()
      .mockRejectedValueOnce(new LegalAcceptanceConflictError("duplicate", "TERMS_OF_SERVICE"))
      .mockResolvedValue(["committed"]);

    await expect(runLegalAcceptanceTransaction(operation)).resolves.toEqual(["committed"]);
    expect(operation).toHaveBeenCalledTimes(2);
  });

  it("never retries a subject that does not exist", async () => {
    const operation = vi
      .fn()
      .mockRejectedValue(new LegalAcceptanceConflictError("unknown_subject", "TERMS_OF_SERVICE"));

    const error = await runLegalAcceptanceTransaction(operation).catch((thrown) => thrown);

    expect(error).toMatchObject({ reason: "unknown_subject" });
    expect(operation).toHaveBeenCalledTimes(1);
  });

  it("gives up after a bounded number of attempts and rethrows the last conflict", async () => {
    const operation = vi
      .fn()
      .mockRejectedValue(new LegalAcceptanceConflictError("serialization", "TERMS_OF_SERVICE"));

    await expect(runLegalAcceptanceTransaction(operation)).rejects.toMatchObject({
      reason: "serialization",
    });
    expect(operation).toHaveBeenCalledTimes(LEGAL_ACCEPTANCE_MAX_ATTEMPTS);
  });

  it("leaves an unrelated failure alone", async () => {
    const operation = vi.fn().mockRejectedValue(new Error("connection lost"));

    await expect(runLegalAcceptanceTransaction(operation)).rejects.toThrow("connection lost");
    expect(operation).toHaveBeenCalledTimes(1);
  });
});

describe("a decline", () => {
  it("is an audit event and never an acceptance record", async () => {
    const transaction = makeTransaction();

    await recordLegalAcceptanceDecline(transaction, {
      subjectReference: "user-1",
      documentCodes: ["TERMS_OF_SERVICE", "BUYER_TERMS"],
      source: "BUYER_SIGN_UP",
    });

    expect(state.rows).toEqual([]);
    expect(transaction.legalAcceptance.create).not.toHaveBeenCalled();
    expect(state.audit).toEqual([
      expect.objectContaining({
        action: "LEGAL_DOCUMENT_ACCEPTANCE_DECLINED",
        actorId: "user-1",
        targetId: null,
        metadata: { codes: ["TERMS_OF_SERVICE", "BUYER_TERMS"], source: "BUYER_SIGN_UP" },
      }),
    ]);
  });

  it("commits on its own behalf so a stopped submission still leaves the refusal behind", async () => {
    state.tx = makeTransaction();
    state.dbFail = false;

    await recordAcceptanceDecline({
      subjectReference: "user-1",
      documentCodes: ["TERMS_OF_SERVICE"],
      source: "ACCOUNT_SETTINGS",
    });

    expect(state.audit.map((event) => event.action)).toEqual([
      "LEGAL_DOCUMENT_ACCEPTANCE_DECLINED",
    ]);
    expect(state.rows).toEqual([]);
  });

  it("does not turn a refusal into a failure the person cannot get past", async () => {
    state.tx = makeTransaction();
    state.dbFail = true;

    await expect(
      recordAcceptanceDecline({
        subjectReference: "user-1",
        documentCodes: ["TERMS_OF_SERVICE"],
        source: "ACCOUNT_SETTINGS",
      }),
    ).resolves.toBeUndefined();

    expect(state.audit).toEqual([]);
  });
});
