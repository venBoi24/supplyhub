import { describe, expect, it } from "vitest";

import {
  findLegalDocument,
  fingerprintLabel,
  legalDocuments,
  upcomingLegalDocuments,
} from "@/content/legal/registry";
import { documentFingerprint } from "@/content/legal/fingerprint";
import { LOCALES } from "@/i18n/config";
import { loadDictionary } from "@/i18n/dictionary";

function leafKeys(value: unknown, prefix = ""): string[] {
  if (typeof value !== "object" || value === null) return [prefix];
  return Object.entries(value).flatMap(([key, child]) =>
    leafKeys(child, prefix ? `${prefix}.${key}` : key),
  );
}

describe("legal document registry", () => {
  it("carries exactly the documents this pack has drafted", () => {
    expect(legalDocuments.map((document) => document.slug)).toEqual([
      "terms-of-service",
      "buyer-terms",
      "seller-agreement",
      "delivery-partner-agreement",
      "privacy-policy",
      "refund-cancellation-policy",
      "acceptable-use-security-policy",
      "dispute-resolution-policy",
    ]);
    expect(legalDocuments.map((document) => document.code)).toEqual([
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

  it("keeps every document an unpublished draft with no effective date", () => {
    for (const document of legalDocuments) {
      expect(document.status).toBe("DRAFT_UNPUBLISHED");
      expect(document.effectiveFrom).toBeNull();
      expect(document.version).toBe("1.0");
      expect(document.preparedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it("names the framework section each document was drafted from", () => {
    for (const document of [...legalDocuments, ...upcomingLegalDocuments]) {
      expect(document.source).toMatch(/^Legal & Policy Framework v1\.0, §/);
    }
  });

  it("fingerprints the exact wording, and only the wording", () => {
    for (const document of legalDocuments) {
      expect(document.fingerprint).toMatch(/^[0-9a-f]{64}$/);
      expect(document.fingerprint).toBe(documentFingerprint(document.body));
      expect(fingerprintLabel(document.fingerprint)).toHaveLength(12);
    }

    const terms = legalDocuments.find((document) => document.slug === "terms-of-service");
    if (!terms) throw new Error("General Terms missing from the registry");
    const edited = {
      ...terms.body,
      preamble: [...terms.body.preamble, "An added sentence."],
    };
    expect(documentFingerprint(edited)).not.toBe(terms.fingerprint);
  });

  it("resolves a document only by its own slug", () => {
    expect(findLegalDocument("buyer-terms")?.code).toBe("BUYER_TERMS");
    expect(findLegalDocument("terms")).toBeUndefined();
    expect(findLegalDocument("")).toBeUndefined();
    expect(findLegalDocument("return-policy")).toBeUndefined();
    // Prefixes of a real slug must not resolve either.
    expect(findLegalDocument("cookie")).toBeUndefined();
    expect(findLegalDocument("TERMS_OF_SERVICE")).toBeUndefined();
  });

  it("holds the Cookie Policy back until its audit is approved", () => {
    // The audit has been carried out, but the policy itself is not drafted for readers yet.
    expect(findLegalDocument("cookie-policy")).toBeUndefined();

    const cookie = upcomingLegalDocuments.find((document) => document.code === "COOKIE_POLICY");
    expect(cookie, "§X stays accounted for in the pack").toBeTruthy();
    expect(cookie?.source).toContain("§X");
    expect(cookie?.blocker).toMatch(/audit has been carried out and reported/i);
    expect(cookie?.blocker).toMatch(/reviewed and approved/i);
    expect(cookie).not.toHaveProperty("slug");
    expect(cookie).not.toHaveProperty("body");
  });

  it("gives every document a distinct identity and a reachable cross-link set", () => {
    const slugs = legalDocuments.map((document) => document.slug);
    const titles = legalDocuments.map((document) => document.title);
    const labelKeys = legalDocuments.map((document) => document.labelKey);
    const fingerprints = legalDocuments.map((document) => document.fingerprint);

    for (const values of [slugs, titles, labelKeys, fingerprints]) {
      expect(new Set(values).size).toBe(values.length);
    }

    for (const document of legalDocuments) {
      expect(document.appliesTo.length, document.slug).toBeGreaterThan(0);
      expect(document.title.trim().length).toBeGreaterThan(0);
      expect(document.summary.trim().length).toBeGreaterThan(20);
      expect(document.related.length, `${document.slug} cross-links`).toBeGreaterThan(0);
      expect(document.related, `${document.slug} links to itself`).not.toContain(document.slug);

      for (const related of document.related) {
        expect(findLegalDocument(related), `${document.slug} -> ${related}`).toBeTruthy();
      }
    }
  });

  it("describes the undrafted documents without offering a route to them", () => {
    const draftedCodes = new Set(legalDocuments.map((document) => document.code));
    expect(upcomingLegalDocuments.length).toBeGreaterThan(0);

    for (const upcoming of upcomingLegalDocuments) {
      expect(draftedCodes.has(upcoming.code)).toBe(false);
      expect(upcoming.blocker.trim().length).toBeGreaterThan(0);
      expect(upcoming.appliesTo.length).toBeGreaterThan(0);
      // Nothing in this shape can become a link: no slug, no body, no version.
      expect(upcoming).not.toHaveProperty("slug");
      expect(upcoming).not.toHaveProperty("body");
    }
  });

  it("accounts for every policy section of the framework", () => {
    const sections = [...legalDocuments, ...upcomingLegalDocuments].map(
      (document) => (document.source.match(/§([IVX]+)/) ?? [])[1],
    );
    // §XI to §XIII are internal checkpoints and register entries, not documents a user would accept.
    expect(sections.sort()).toEqual(["I", "II", "III", "IV", "IX", "V", "VI", "VII", "VIII", "X"]);
  });

  it("lists acceptance and versioning as unimplemented rather than omitting it", () => {
    const records = upcomingLegalDocuments.find(
      (document) => document.code === "ACCEPTANCE_AND_VERSIONING_RECORDS",
    );
    expect(
      records,
      "the framework's §IX belongs to the pack the Legal Center describes",
    ).toBeTruthy();
    expect(records?.source).toContain("§IX");
    expect(records?.blocker).toMatch(/no acceptance is recorded/i);
    // The mechanism is written; what is missing is the applied storage change and a published document.
    // Neither may read as done.
    expect(records?.blocker).toMatch(/prepared but not applied/i);
    expect(records?.blocker).toMatch(/unpublished draft/i);
    expect(records?.blocker).not.toMatch(/has not been written|does not exist/i);
  });

  it.each(LOCALES)(
    "has a %s label for every document a navigation list can render",
    async (locale) => {
      const dictionary = await loadDictionary(locale);
      const keys = new Set(leafKeys(dictionary));

      for (const document of legalDocuments) {
        expect(keys.has(document.labelKey)).toBe(true);
      }
      for (const key of [
        "footer.legal",
        "footer.legalCenter",
        "account.shell.legal",
        "account.settings.legalTitle",
        "account.settings.legalBody",
      ]) {
        expect(keys.has(key)).toBe(true);
      }
    },
  );

  it("translates every legal interface string instead of leaving a key behind", async () => {
    const dictionary = await loadDictionary("en");
    const legal = (dictionary as unknown as { legal: Record<string, string> }).legal;

    for (const [key, value] of Object.entries(legal)) {
      expect(value.trim().length, `legal.${key}`).toBeGreaterThan(0);
      expect(value, `legal.${key}`).not.toBe(`legal.${key}`);
      expect(value, `legal.${key}`).not.toMatch(/\{(?!\w+\})[^}]*\}/);
    }

    // Headings that count documents interpolate the count rather than hard-coding it.
    expect(legal.availableHeading).toContain("{count}");
    expect(legal.pendingHeading).toContain("{count}");
  });
});
