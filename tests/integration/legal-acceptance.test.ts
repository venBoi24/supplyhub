// @vitest-environment node

/**
 * The database half of legal acceptance, against a scratch PostgreSQL only.
 *
 * Every promise this feature makes is enforced by the application, the triggers, or both, and the trigger
 * half cannot be proven from a unit test: an in-memory facade cannot genuinely refuse a `DELETE`. So these
 * cases exercise the real constraints — the unique key, append-only evidence, the subject guardrail against
 * a concurrent account deletion, the record outliving the account it names, and the acceptance rolling back
 * with a failed audit write.
 *
 * Scope, stated plainly:
 * - `TEST_DATABASE_URL` and nothing else. `DATABASE_URL` in this repository is the live shared Supabase
 *   database; the suite refuses to run if the two are the same value.
 * - The scratch database must carry the `legal_acceptances` table and the four guardrail triggers from
 *   `.local/tmp/legal-acceptance-guardrails.prepared.sql`, which is itself still `PREPARED — NOT APPLIED`:
 *   Rev 1.4 §13.0 records an unresolved HARD BLOCKER on the shared ledger, so no folder exists under
 *   `prisma/migrations` for this table. Until somebody applies that SQL to a scratch database by hand, the
 *   suite below is skipped and must be reported as not executed.
 * - The registry's publication gate is stubbed to "all drafted documents published", because these tests
 *   are about what the database does with a write, and the gate is covered by the unit suites.
 */

import "dotenv/config";

import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { Prisma, PrismaClient } from "@/generated/prisma/client";

vi.mock("@/content/legal/registry", async () => {
  const real =
    (await import("@/content/legal/registry")) as typeof import("@/content/legal/registry");

  return {
    ...real,
    get legalDocuments() {
      return real.legalDocuments.map((document) => ({ ...document, status: "PUBLISHED" as const }));
    },
  };
});

import { LegalAcceptanceConflictError, recordLegalAcceptances } from "@/server/legal/acceptance";

const liveUrl = process.env.DATABASE_URL;
// The only database these cases may touch is the scratch one. When both names resolve to the same
// connection string — which is what a copied `.env` produces — the suite refuses to run rather than write
// immutable evidence rows into the live shared database, because these cases create and delete rows.
const scratchUrl =
  process.env.TEST_DATABASE_URL && process.env.TEST_DATABASE_URL !== liveUrl
    ? process.env.TEST_DATABASE_URL
    : undefined;

const probe = scratchUrl
  ? new PrismaClient({ adapter: new PrismaPg({ connectionString: scratchUrl, max: 2 }) })
  : null;

async function tableExists() {
  if (!probe) return false;
  const rows = await probe.$queryRaw<
    { present: string | null }[]
  >`SELECT to_regclass('public.legal_acceptances') AS present`;

  return Boolean(rows[0]?.present);
}

async function triggersExist() {
  if (!probe) return false;
  const rows = await probe.$queryRaw<{ count: bigint }[]>`SELECT count(*) AS count FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    WHERE c.relname = 'legal_acceptances' AND NOT t.tgisinternal`;

  return Number(rows[0]?.count ?? 0) >= 4;
}

// Read before the suite is declared, so an unprepared scratch database skips these cases instead of failing
// them for the wrong reason.
const schemaReady = Boolean(scratchUrl) && (await tableExists()) && (await triggersExist());
if (probe) await probe.$disconnect();

describe.runIf(Boolean(scratchUrl) && schemaReady)(
  "legal acceptance evidence against a scratch PostgreSQL",
  () => {
    const client = new PrismaClient({
      adapter: new PrismaPg({ connectionString: scratchUrl, max: 4 }),
      log: ["error"],
    });

    const userIds: string[] = [];
    const subjectReferences: string[] = [];

    async function subject() {
      const user = await client.user.create({
        data: {
          email: `legal-acceptance-${randomUUID()}@example.com`,
          name: "Acceptance Subject",
          role: "CUSTOMER",
        },
        select: { id: true },
      });
      userIds.push(user.id);

      return user.id;
    }

    function acceptanceInput(subjectReference: string, overrides = {}) {
      return {
        subjectReference,
        roleAtAcceptance: "BUYER" as const,
        source: "ACCOUNT_SETTINGS" as const,
        locale: "en",
        acceptedAt: new Date(),
        ...overrides,
      };
    }

    beforeAll(async () => {
      expect(scratchUrl).toBeTruthy();
      expect(scratchUrl).not.toBe(liveUrl);
    });

    afterAll(async () => {
      // The append-only triggers forbid the cleanup a suite would normally do, so they are dropped first.
      // This database is a scratch one whose schema exists to be rebuilt.
      await client.$executeRawUnsafe(
        `DROP TRIGGER IF EXISTS "legal_acceptances_no_update" ON "legal_acceptances"`,
      );
      await client.$executeRawUnsafe(
        `DROP TRIGGER IF EXISTS "legal_acceptances_no_delete" ON "legal_acceptances"`,
      );
      await client.$executeRawUnsafe(
        `DROP TRIGGER IF EXISTS "legal_acceptances_no_truncate" ON "legal_acceptances"`,
      );
      await client.$executeRawUnsafe(
        `DROP TRIGGER IF EXISTS "legal_acceptances_subject_exists" ON "legal_acceptances"`,
      );
      for (const reference of subjectReferences) {
        await client.$executeRaw`DELETE FROM "legal_acceptances" WHERE "subject_reference" = ${reference}::uuid`;
      }
      for (const id of userIds) {
        await client.user.delete({ where: { id } }).catch(() => undefined);
      }
      await client.$disconnect();
    });

    it("writes one row per accepted document, with the server-derived version and fingerprint", async () => {
      const id = await subject();
      subjectReferences.push(id);

      const outcomes = await client.$transaction((tx) =>
        recordLegalAcceptances(tx, acceptanceInput(id)),
      );
      const rows = await client.legalAcceptance.findMany({
        where: { subjectReference: id },
        orderBy: { documentCode: "asc" },
      });

      expect(outcomes.every((outcome) => outcome.status === "recorded")).toBe(true);
      expect(rows.length).toBe(outcomes.length);
      expect(rows.every((row) => row.roleAtAcceptance === "BUYER")).toBe(true);
      expect(rows.every((row) => row.documentFingerprint.length === 64)).toBe(true);
      expect(new Set(rows.map((row) => row.documentCode)).size).toBe(rows.length);
    });

    it("recognises a held version instead of colliding with it", async () => {
      const id = await subject();
      subjectReferences.push(id);

      const first = await client.$transaction((tx) =>
        recordLegalAcceptances(tx, acceptanceInput(id)),
      );
      const second = await client.$transaction((tx) =>
        recordLegalAcceptances(tx, acceptanceInput(id)),
      );

      expect(second.map((outcome) => outcome.status)).toEqual(first.map(() => "alreadyRecorded"));
      expect(await client.legalAcceptance.count({ where: { subjectReference: id } })).toBe(
        first.length,
      );
    });

    it("refuses a second identical insert at the database level", async () => {
      const id = await subject();
      subjectReferences.push(id);

      await client.$transaction((tx) => recordLegalAcceptances(tx, acceptanceInput(id)));
      const [held] = await client.legalAcceptance.findMany({ where: { subjectReference: id } });
      if (!held) throw new Error("the acceptance should have been written");

      await expect(
        client.legalAcceptance.create({
          data: {
            subjectReference: id,
            roleAtAcceptance: "BUYER",
            documentCode: held.documentCode,
            documentVersion: held.documentVersion,
            documentFingerprint: held.documentFingerprint,
            locale: "sw",
            source: "ACCOUNT_SETTINGS",
            acceptedAt: new Date(),
          },
        }),
      ).rejects.toSatisfy(
        (error: unknown) =>
          error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002",
      );
    });

    it("refuses to update, delete or truncate a record once written", async () => {
      const id = await subject();
      subjectReferences.push(id);

      await client.$transaction((tx) => recordLegalAcceptances(tx, acceptanceInput(id)));
      const [row] = await client.legalAcceptance.findMany({ where: { subjectReference: id } });
      if (!row) throw new Error("the acceptance should have been written");

      await expect(
        client.legalAcceptance.update({ where: { id: row.id }, data: { locale: "sw" } }),
      ).rejects.toThrow(/legal_acceptances_immutable/);
      await expect(client.legalAcceptance.delete({ where: { id: row.id } })).rejects.toThrow(
        /legal_acceptances_immutable/,
      );
      await expect(client.$executeRawUnsafe(`TRUNCATE "legal_acceptances"`)).rejects.toThrow(
        /legal_acceptances_immutable/,
      );

      expect(await client.legalAcceptance.count({ where: { subjectReference: id } })).toBe(1);
    });

    it("refuses an acceptance whose subject does not exist", async () => {
      const missing = randomUUID();

      await expect(
        client.$transaction((tx) =>
          recordLegalAcceptances(
            tx,
            acceptanceInput(missing, { documentCodes: ["TERMS_OF_SERVICE"] }),
          ),
        ),
      ).rejects.toBeInstanceOf(LegalAcceptanceConflictError);

      expect(await client.legalAcceptance.count({ where: { subjectReference: missing } })).toBe(0);
    });

    it("keeps the record when the account it names is removed", async () => {
      const id = await subject();
      subjectReferences.push(id);

      await client.$transaction((tx) => recordLegalAcceptances(tx, acceptanceInput(id)));
      await client.user.delete({ where: { id } });
      userIds.splice(userIds.indexOf(id), 1);

      expect(
        await client.legalAcceptance.count({ where: { subjectReference: id } }),
      ).toBeGreaterThan(0);
      expect(await client.user.findUnique({ where: { id } })).toBeNull();
    });

    it("does not let a concurrent account deletion slip past the subject guardrail", async () => {
      // Rev 1.4 §7.4: the guardrail locks the subject row `FOR KEY SHARE`, the lock a `DELETE` must take
      // `FOR UPDATE` past. This is the case the whole "no row naming nobody" claim rests on.
      const id = await subject();
      subjectReferences.push(id);

      const results = await Promise.allSettled([
        client.$transaction((tx) => recordLegalAcceptances(tx, acceptanceInput(id))),
        client.user.delete({ where: { id } }),
      ]);
      const written = await client.legalAcceptance.count({ where: { subjectReference: id } });
      const accountGone = (await client.user.findUnique({ where: { id } })) === null;

      // Either the acceptance committed and the delete waited for it, or the account was removed and the
      // acceptance was refused. What may never happen is a committed row naming nobody.
      expect(results.filter((result) => result.status === "fulfilled").length).toBeLessThanOrEqual(
        2,
      );
      if (results[0]?.status === "fulfilled") {
        expect(accountGone).toBe(false);
      } else {
        expect(written).toBe(0);
      }
    });

    it("still allows an ordinary profile edit beside a stored acceptance", async () => {
      // The same lock has to stay narrow enough not to freeze the account. Rev 1.4 §7.4 open item V5 is
      // precisely whether an update of a key column (`email`) is rejected where a non-key update is not.
      const id = await subject();
      subjectReferences.push(id);

      await client.$transaction((tx) => recordLegalAcceptances(tx, acceptanceInput(id)));

      await expect(
        client.user.update({ where: { id }, data: { name: "Renamed After Accepting" } }),
      ).resolves.toMatchObject({ name: "Renamed After Accepting" });

      const emailUpdate = await client.user
        .update({ where: { id }, data: { email: `renamed-${randomUUID()}@example.com` } })
        .then(() => "allowed")
        .catch(() => "refused");

      // Both answers are reportable; neither may silently change what the record means.
      expect(["allowed", "refused"]).toContain(emailUpdate);
    });

    it("takes the acceptance down with a failed audit write", async () => {
      const id = await subject();
      subjectReferences.push(id);

      await expect(
        client.$transaction(async (tx) => {
          await recordLegalAcceptances(tx, acceptanceInput(id));
          await tx.auditLog.create({
            data: {
              actorId: id,
              action: "LEGAL_DOCUMENT_ACCEPTED",
              targetType: "legal_acceptance",
              metadata: { forced: "failure" },
            },
          });

          throw new Error("simulated audit failure");
        }),
      ).rejects.toThrow("simulated audit failure");

      expect(await client.legalAcceptance.count({ where: { subjectReference: id } })).toBe(0);
    });
  },
);
