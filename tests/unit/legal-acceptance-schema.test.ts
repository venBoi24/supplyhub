// @vitest-environment node

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Two of the five things this feature promises live outside the TypeScript: the evidence table has no
 * path back to `users`, and nothing may rewrite a record once written. Both are declarations in files that
 * no runtime test here can execute — the shared database is a hard blocker (Rev 1.4 §13.0) — so the shape
 * is asserted textually, and the prepared guardrail SQL is checked as the artifact it is: complete, and
 * unapplied.
 */

const root = resolve(process.cwd());
const read = (relative: string) => readFileSync(join(root, relative), "utf8");

const schema = read("prisma/schema.prisma");
const guardrails = read(".local/tmp/legal-acceptance-guardrails.prepared.sql");

function model(name: string) {
  const match = new RegExp(`^model ${name} \\{([\\s\\S]*?)^\\}`, "m").exec(schema);
  if (!match) throw new Error(`prisma/schema.prisma must declare model ${name}`);

  return match[1] ?? "";
}

function enumBlock(name: string) {
  const match = new RegExp(`^enum ${name} \\{([\\s\\S]*?)^\\}`, "m").exec(schema);
  if (!match) throw new Error(`prisma/schema.prisma must declare enum ${name}`);

  return (match[1] ?? "")
    .split("\n")
    .map((line) => line.replace(/\/\/.*$/, "").trim())
    .filter(Boolean);
}

describe("the LegalAcceptance model", () => {
  const legalAcceptance = model("LegalAcceptance");

  it("maps to the table the guardrail SQL names", () => {
    expect(legalAcceptance).toContain('@@map("legal_acceptances")');
    expect(guardrails).toContain('"legal_acceptances"');
  });

  it("keys the record by subject, capacity, document and version", () => {
    expect(legalAcceptance).toContain(
      "@@unique([subjectReference, roleAtAcceptance, documentCode, documentVersion]",
    );
    expect(legalAcceptance).toContain("@@index([documentCode, documentVersion, acceptedAt])");
  });

  it("carries no mutation or soft-delete column", () => {
    // Append-only means append-only at the column level too: a row that could be updated or hidden is a
    // row whose "we never rewrite evidence" sentence would be about the triggers rather than the data.
    expect(legalAcceptance).not.toMatch(/\bupdatedAt\b/);
    expect(legalAcceptance).not.toMatch(/\bdeletedAt\b/);
    expect(legalAcceptance).toMatch(/\bcreatedAt\b/);
  });

  it("stores no name, email, phone or address of the subject", () => {
    for (const column of ["name", "email", "phone", "address", "ipAddress", "userAgent"]) {
      expect(legalAcceptance, column).not.toMatch(new RegExp(`\\b${column}\\b`, "i"));
    }
    expect(legalAcceptance).toContain("@db.VarChar(64)");
  });

  it("points at the subject without a foreign key, and gives User no relation back", () => {
    expect(legalAcceptance).toContain('@map("subject_reference")');
    expect(legalAcceptance).not.toMatch(/\bUser\b/);
    expect(legalAcceptance).not.toContain("relation(");
    expect(model("User")).not.toMatch(/legalAcceptance/i);
  });

  it("leaves the acceptance timestamp to the writer", () => {
    // A database default would let a row be stamped with a time nobody asserted, which is the one value
    // the record exists to carry.
    expect(legalAcceptance).toMatch(/acceptedAt\s+DateTime\s+@map\("accepted_at"\)/);
    expect(legalAcceptance).not.toMatch(/acceptedAt[^@]*@default/);
  });
});

describe("the acceptance enums", () => {
  it("names the four capacities, and nothing else", () => {
    expect(enumBlock("LegalActorRole")).toEqual([
      "BUYER",
      "SELLER",
      "SELLER_MANAGED_AGENT",
      "INDEPENDENT_AGENT",
    ]);
  });

  it("names only drafted documents", () => {
    // §IX (this record mechanism) and §X (cookies) have no text, so a code for them would be an enum
    // label no acceptance could ever satisfy.
    expect(enumBlock("LegalDocumentCode")).toEqual([
      "TERMS_OF_SERVICE",
      "BUYER_TERMS",
      "SELLER_AGREEMENT",
      "DELIVERY_PARTNER_AGREEMENT",
      "PRIVACY_POLICY",
      "REFUND_CANCELLATION_POLICY",
      "ACCEPTABLE_USE_SECURITY_POLICY",
      "DISPUTE_RESOLUTION_POLICY",
    ]);
  });

  it("names the five server paths an acceptance can arrive through", () => {
    expect(enumBlock("LegalAcceptanceSource")).toEqual([
      "BUYER_SIGN_UP",
      "SELLER_SIGN_UP",
      "SELLER_VERIFICATION",
      "COURIER_APPLICATION",
      "ACCOUNT_SETTINGS",
    ]);
  });

  it("adds exactly two audit labels for this feature", () => {
    // A decline has its own label so "they were shown it" and "they agreed to it" cannot collapse into one
    // row; nothing here borrows a marketing-consent category, which stays a separate choice.
    expect(enumBlock("AuditAction").filter((entry) => entry.startsWith("LEGAL_"))).toEqual([
      "LEGAL_DOCUMENT_ACCEPTED",
      "LEGAL_DOCUMENT_ACCEPTANCE_DECLINED",
    ]);
  });
});

describe("the prepared guardrail SQL", () => {
  it("says out loud that it has never been executed", () => {
    expect(guardrails).toContain("PREPARED — NOT APPLIED");
    expect(guardrails).toContain("THIS FILE HAS NEVER BEEN EXECUTED AGAINST ANY DATABASE.");
    expect(guardrails).toContain("HARD BLOCKER");
  });

  it("declares exactly the four triggers over two functions", () => {
    const triggers = [...guardrails.matchAll(/CREATE TRIGGER "([^"]+)"/g)].map((m) => m[1]);
    expect(triggers).toEqual([
      "legal_acceptances_no_update",
      "legal_acceptances_no_delete",
      "legal_acceptances_no_truncate",
      "legal_acceptances_subject_exists",
    ]);
    const functions = [...guardrails.matchAll(/CREATE FUNCTION "([^"]+)"/g)].map((m) => m[1]);
    expect(functions).toEqual([
      "legal_acceptances_reject_mutation",
      "legal_acceptances_require_subject",
    ]);
    expect(guardrails).toContain("FOR EACH STATEMENT EXECUTE FUNCTION");
    expect(guardrails).toContain("RAISE EXCEPTION 'legal_acceptances_immutable';");
    expect(guardrails).toContain("RAISE EXCEPTION 'legal_acceptances_unknown_subject';");
  });

  it("guards the subject with a lock a concurrent delete cannot slip past", () => {
    expect(guardrails).toContain("FOR KEY SHARE");
    expect(guardrails).toContain("IF NOT FOUND THEN");
  });

  it("created no migration folder, because a folder would be an unattended production apply", () => {
    // `vercel-build` runs `prisma migrate deploy`, so the only safe place for this SQL is outside
    // prisma/migrations until the ledger discrepancy in Rev 1.4 §13.0 is reconciled.
    const migrations = readdirSync(join(root, "prisma/migrations"));
    expect(migrations.filter((name) => /legal/i.test(name))).toEqual([]);
    expect(existsSync(join(root, "prisma/migrations/legal_acceptances_guardrails"))).toBe(false);
  });
});

describe("the refusal a journey may leave behind", () => {
  // Rev 1.4 §10 row 8: a decline is an audit event and never an acceptance row. That only holds where a
  // subject exists to be named, so the guard is per-flow rather than a general rule.
  const declineCall = /await recordAcceptanceDecline\(\{[\s\S]{0,200}?source:\s*"([A-Z_]+)"/;

  for (const [file, source] of [
    ["src/features/legal/actions.ts", "ACCOUNT_SETTINGS"],
    ["src/features/vendors/onboarding-actions.ts", "SELLER_VERIFICATION"],
    ["src/features/delivery/courier-onboarding-actions.ts", "COURIER_APPLICATION"],
  ] as const) {
    it(`records the refusal in ${source}`, () => {
      const match = declineCall.exec(read(file));
      expect(match, `${file} must record a refusal`).not.toBeNull();
      expect(match?.[1]).toBe(source);
    });
  }

  it("refuses to audit a decline that has no account to name", () => {
    // `audit_logs.actor_id` is a foreign key to `users`, so a declined sign-up — where no row was ever
    // created — has nothing to point at. The form error is the honest record of it.
    expect(read("src/features/identity/actions.ts")).not.toContain("recordAcceptanceDecline(");
  });
});
