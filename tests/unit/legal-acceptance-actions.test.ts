// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

import { Prisma } from "@/generated/prisma/client";

const state = vi.hoisted(() => ({
  actor: null as null | { id: string; role: string },
  allowed: true,
  publish: [] as string[],
  versions: {} as Record<string, string>,
  rows: [] as Record<string, unknown>[],
  audit: [] as Record<string, unknown>[],
  queries: [] as string[],
  fail: null as null | Error,
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/auth/session", () => ({ getSessionActor: async () => state.actor }));
vi.mock("@/server/audit/audit-log", () => ({
  recordAuditEvent: async (_client: unknown, input: Record<string, unknown>) => {
    state.audit.push(input);
  },
}));
vi.mock("@/server/security/rate-limit", () => ({
  consumeRateLimit: vi.fn(() => state.allowed),
}));
vi.mock("@/server/security/auth-rate-limits", () => ({
  AUTH_RATE_LIMITS: { legalAcceptanceByUser: { limit: 5, windowSeconds: 60 } },
}));
vi.mock("@/i18n/server", async () => {
  const { defaultTranslator } = await import("@/i18n/dictionary");
  return { getServerI18n: async () => ({ t: defaultTranslator, locale: "en" }) };
});
vi.mock("@/content/legal/registry", async () => {
  const real =
    (await import("@/content/legal/registry")) as typeof import("@/content/legal/registry");

  return {
    ...real,
    // Publication and version are the two registry facts every surface branches on, so the suite has to
    // be able to move them without rewriting the drafted text.
    get legalDocuments() {
      return real.legalDocuments.map((document) => ({
        ...document,
        status: state.publish.includes(document.code) ? ("PUBLISHED" as const) : document.status,
        version: state.versions[document.code] ?? document.version,
      }));
    },
  };
});

const fakeTransaction = {
  legalAcceptance: {
    findMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
      state.queries.push("transaction.findMany");

      return state.rows.filter(
        (row) =>
          row.subjectReference === where.subjectReference &&
          row.roleAtAcceptance === where.roleAtAcceptance &&
          ((where.documentCode as { in: string[] }).in as string[]).includes(
            row.documentCode as string,
          ),
      );
    }),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      if (state.fail) throw state.fail;

      const row = { id: `la-${state.rows.length + 1}`, ...data };
      state.rows.push(row);

      return row;
    }),
  },
};

vi.mock("@/server/db/client", () => ({
  getDatabase: () => ({
    // A plain buyer: no vendor row, no courier profile.
    vendor: { findUnique: vi.fn(async () => null) },
    courierProfile: { findUnique: vi.fn(async () => null) },
    legalAcceptance: {
      findMany: vi.fn(async () => {
        state.queries.push("findLegalAcceptances");

        return state.rows;
      }),
    },
    $transaction: vi.fn(async (operation: (tx: unknown) => Promise<unknown>) => {
      state.queries.push("$transaction");

      return operation(fakeTransaction);
    }),
  }),
}));

import { revalidatePath } from "next/cache";
import { acceptLegalDocumentsAction } from "@/features/legal/actions";
import { consumeRateLimit } from "@/server/security/rate-limit";
import { defaultTranslator as t } from "@/i18n/dictionary";
import { LEGAL_ACCEPTANCE_FIELD, legalAcceptanceTickName } from "@/features/legal/ticks";
import { isAffirming, legalAcceptanceView } from "@/features/legal/acceptance-view";
import { legalDocuments } from "@/content/legal/registry";

const BUYER = { id: "user-1", role: "CUSTOMER" } as const;
const ADMIN = { id: "admin-1", role: "ADMIN" } as const;

function submission(codes: string[], extra: Record<string, string> = {}) {
  const formData = new FormData();
  for (const [key, value] of Object.entries(extra)) formData.set(key, value);
  for (const code of codes) formData.set(legalAcceptanceTickName(code), "true");

  return formData;
}

function versionOf(code: string) {
  return state.versions[code] ?? legalDocuments.find((d) => d.code === code)?.version;
}

beforeEach(() => {
  state.actor = BUYER;
  state.allowed = true;
  state.publish = [];
  state.versions = {};
  state.rows = [];
  state.audit = [];
  state.queries = [];
  state.fail = null;
  vi.clearAllMocks();
});

describe("acceptLegalDocumentsAction", () => {
  it("asks a signed-out visitor to sign in rather than recording an anonymous act", async () => {
    state.actor = null;

    const result = await acceptLegalDocumentsAction({ status: "idle" }, submission([]));

    expect(result).toEqual({ status: "error", message: t("account.settings.signInAgain") });
    expect(state.queries).toEqual([]);
  });

  it("spends nothing on a submission over the per-user limit", async () => {
    state.allowed = false;
    state.publish = ["TERMS_OF_SERVICE"];

    const result = await acceptLegalDocumentsAction(
      { status: "idle" },
      submission(["TERMS_OF_SERVICE"]),
    );

    expect(result).toEqual({ status: "error", message: t("legal.acceptRateLimited") });
    // The bucket is keyed to the session account, so one person cannot queue attempts against another.
    expect(consumeRateLimit).toHaveBeenCalledWith("legal-acceptance:user-1", {
      limit: 5,
      windowSeconds: 60,
    });
    expect(state.queries).toEqual([]);
  });

  it("is inert while nothing in the capacity is published: no query, no row", async () => {
    const result = await acceptLegalDocumentsAction({ status: "idle" }, submission([]));

    expect(result).toEqual({ status: "success", message: t("legal.acceptNothingOutstanding") });
    // The evidence table does not exist in the shared database yet, so an unpublished pack may not even
    // read it.
    expect(state.queries).toEqual([]);
  });

  it("refuses a partial agreement and writes nothing for it", async () => {
    state.publish = ["TERMS_OF_SERVICE", "PRIVACY_POLICY"];

    const result = await acceptLegalDocumentsAction(
      { status: "idle" },
      submission(["TERMS_OF_SERVICE"]),
    );

    expect(result.status).toBe("error");
    expect(result.message).toBe(t("legal.acceptMissingTick"));
    expect(result.fieldErrors).toEqual({
      [LEGAL_ACCEPTANCE_FIELD]: t("legal.acceptMissingTick"),
    });
    // A refusal is not evidence: no acceptance row is written for it. What is kept is the audit line the
    // proposal asks for (§10 row 8), naming the documents that were offered and left unticked.
    expect(state.rows).toEqual([]);
    expect(state.audit.map((event) => event.action)).toEqual([
      "LEGAL_DOCUMENT_ACCEPTANCE_DECLINED",
    ]);
    expect(state.audit[0]).toMatchObject({
      actorId: "user-1",
      targetId: null,
      metadata: {
        codes: ["PRIVACY_POLICY", "TERMS_OF_SERVICE"],
        source: "ACCOUNT_SETTINGS",
      },
    });
  });

  it("records the server's own document set once every box is ticked", async () => {
    state.publish = ["TERMS_OF_SERVICE", "PRIVACY_POLICY"];

    const result = await acceptLegalDocumentsAction(
      { status: "idle" },
      submission(["TERMS_OF_SERVICE", "PRIVACY_POLICY"]),
    );

    expect(result).toEqual({ status: "success", message: t("legal.acceptSuccess") });
    expect(state.rows.map((row) => row.documentCode).sort()).toEqual([
      "PRIVACY_POLICY",
      "TERMS_OF_SERVICE",
    ]);
    expect(revalidatePath).toHaveBeenCalledWith("/account/settings");
    // The audit trail is written beside the evidence, one event per acceptance, so the table is never the
    // only copy of the fact.
    expect(state.audit.map((event) => event.action)).toEqual([
      "LEGAL_DOCUMENT_ACCEPTED",
      "LEGAL_DOCUMENT_ACCEPTED",
    ]);

    for (const row of state.rows) {
      expect(row).toMatchObject({
        subjectReference: "user-1",
        roleAtAcceptance: "BUYER",
        source: "ACCOUNT_SETTINGS",
        locale: "en",
      });
    }
  });

  it("ignores an identity, a capacity and a version supplied by the browser", async () => {
    state.publish = ["TERMS_OF_SERVICE"];

    await acceptLegalDocumentsAction(
      { status: "idle" },
      submission(["TERMS_OF_SERVICE", "SELLER_AGREEMENT", "NOT_A_DOCUMENT"], {
        subjectReference: "someone-else",
        roleAtAcceptance: "SELLER",
        documentVersion: "9.9",
        documentFingerprint: "0".repeat(64),
        locale: "fr",
      }),
    );

    expect(state.rows).toHaveLength(1);
    expect(state.rows[0]).toMatchObject({
      subjectReference: "user-1",
      roleAtAcceptance: "BUYER",
      documentCode: "TERMS_OF_SERVICE",
      documentVersion: versionOf("TERMS_OF_SERVICE"),
      locale: "en",
    });
    expect(state.rows[0]?.documentFingerprint).not.toBe("0".repeat(64));
  });

  it("reports an account as current instead of inventing an act for it", async () => {
    state.publish = ["TERMS_OF_SERVICE"];
    state.rows.push({
      id: "la-0",
      subjectReference: "user-1",
      roleAtAcceptance: "BUYER",
      documentCode: "TERMS_OF_SERVICE",
      documentVersion: versionOf("TERMS_OF_SERVICE"),
    });

    const result = await acceptLegalDocumentsAction(
      { status: "idle" },
      submission(["TERMS_OF_SERVICE"]),
    );

    expect(result).toEqual({ status: "success", message: t("legal.acceptCurrentNote") });
    expect(state.rows).toHaveLength(1);
  });

  it("gives an administrator no acceptance to perform", async () => {
    state.actor = ADMIN;
    state.publish = ["TERMS_OF_SERVICE"];

    const result = await acceptLegalDocumentsAction(
      { status: "idle" },
      submission(["TERMS_OF_SERVICE"]),
    );

    expect(result).toEqual({ status: "error", message: t("legal.acceptUnsupportedCapacity") });
    expect(state.queries).not.toContain("$transaction");
  });

  it("reports a guardrail conflict as a conflict, not as a failure to record", async () => {
    state.publish = ["TERMS_OF_SERVICE"];
    state.fail = new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
      code: "P2002",
      clientVersion: "6.0.0",
    });

    const result = await acceptLegalDocumentsAction(
      { status: "idle" },
      submission(["TERMS_OF_SERVICE"]),
    );

    expect(result).toEqual({ status: "error", message: t("legal.acceptConflict") });
    // The retry re-runs the whole transaction, so the same transaction is opened more than once.
    expect(state.queries.filter((entry) => entry === "$transaction").length).toBeGreaterThan(1);
  });

  it("keeps an unrelated outage out of the user's vocabulary", async () => {
    state.publish = ["TERMS_OF_SERVICE"];
    state.fail = new Error("connection pool exhausted");

    const result = await acceptLegalDocumentsAction(
      { status: "idle" },
      submission(["TERMS_OF_SERVICE"]),
    );

    expect(result).toEqual({ status: "error", message: t("legal.acceptFailed") });
    expect(state.queries.filter((entry) => entry === "$transaction")).toHaveLength(1);
  });
});

describe("the view an acceptance surface is built from", () => {
  it("offers only published documents", async () => {
    state.publish = ["TERMS_OF_SERVICE"];

    const view = await legalAcceptanceView(BUYER);

    expect(view.controls.map((control) => control.code)).toEqual(["TERMS_OF_SERVICE"]);
    expect(view.publishedCount).toBe(1);
    expect(view.requiredCount).toBe(
      legalDocuments.filter((document) =>
        (document.appliesTo as readonly string[]).includes("BUYER"),
      ).length,
    );
  });

  it("re-offers a document the owner republished, leaving the old record alone", async () => {
    state.publish = ["TERMS_OF_SERVICE"];
    state.rows.push({
      id: "la-0",
      subjectReference: "user-1",
      roleAtAcceptance: "BUYER",
      documentCode: "TERMS_OF_SERVICE",
      documentVersion: versionOf("TERMS_OF_SERVICE"),
    });

    expect((await legalAcceptanceView(BUYER)).controls).toEqual([]);

    state.versions.TERMS_OF_SERVICE = "2.0";
    const republished = await legalAcceptanceView(BUYER);

    expect(republished.controls.map((control) => control.version)).toEqual(["2.0"]);
    expect(state.rows[0]).toMatchObject({ id: "la-0", documentVersion: "1.0" });
  });

  it("declares an affirmation only when every published document in the capacity is ticked", async () => {
    state.publish = ["TERMS_OF_SERVICE", "PRIVACY_POLICY"];
    const view = await legalAcceptanceView(BUYER);

    expect(isAffirming(view, submission([]))).toBe(false);
    expect(isAffirming(view, submission(["TERMS_OF_SERVICE"]))).toBe(false);
    expect(isAffirming(view, submission(["TERMS_OF_SERVICE", "PRIVACY_POLICY"]))).toBe(true);
    // A tick for something this capacity was never offered changes nothing.
    expect(isAffirming(view, submission(["SELLER_AGREEMENT"]))).toBe(false);
  });

  it("affirms nothing while the pack is inert", async () => {
    const view = await legalAcceptanceView(BUYER);

    expect(view.controls).toEqual([]);
    expect(isAffirming(view, submission(["TERMS_OF_SERVICE"]))).toBe(false);
    expect(state.queries).toEqual([]);
  });
});
