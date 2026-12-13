// @vitest-environment node

import { describe, expect, it } from "vitest";

import { fingerprintLabel, legalDocuments } from "@/content/legal/registry";
import {
  FINGERPRINT_HISTORY,
  historicalFingerprint,
  isKnownFingerprint,
} from "@/content/legal/fingerprint-history";
import { canonicalText, documentFingerprint } from "@/content/legal/fingerprint";

/**
 * `FINGERPRINT_HISTORY` is the only thing that keeps a stored acceptance record interpretable after the
 * document module moves on, so it has to be provably the digest of the text it names — not a value copied
 * from an earlier run and left behind by a wording change.
 */

describe("the fingerprint history", () => {
  it("recomputes to the live registry bodies, character for character", () => {
    for (const document of legalDocuments) {
      const recorded = historicalFingerprint(document.code, document.version);

      expect(recorded, document.code).toBe(document.fingerprint);
      if (document.body) {
        expect(documentFingerprint(document.body), document.code).toBe(recorded);
      }
    }
  });

  it("covers every drafted document at the version the registry carries", () => {
    for (const document of legalDocuments) {
      expect(FINGERPRINT_HISTORY[document.version], document.version).toBeDefined();
      expect(Object.keys(FINGERPRINT_HISTORY[document.version] ?? {})).toContain(document.code);
    }

    expect(legalDocuments.every((document) => document.version === "1.0")).toBe(true);
    expect(Object.keys(FINGERPRINT_HISTORY)).toEqual(["1.0"]);
    expect(Object.keys(FINGERPRINT_HISTORY["1.0"] ?? {}).sort()).toEqual(
      legalDocuments.map((document) => document.code).sort(),
    );
  });

  it("stores full digests, never the shortened label a page shows", () => {
    for (const [version, byCode] of Object.entries(FINGERPRINT_HISTORY)) {
      for (const [code, fingerprint] of Object.entries(byCode)) {
        expect(fingerprint, `${version}/${code}`).toMatch(/^[0-9a-f]{64}$/);
        expect(fingerprintLabel(fingerprint)).toBe(fingerprint.slice(0, 12));
      }
    }
  });

  it("distinguishes a wording change from a reformatting", () => {
    const terms = legalDocuments.find((document) => document.code === "TERMS_OF_SERVICE");
    const body = terms?.body;
    if (!body) throw new Error("the general terms must carry a body");

    // Reformatting the module is not a change to the terms somebody agreed to.
    const reformatted = {
      ...body,
      preamble: body.preamble.map((line) => `   ${line.replace(/\s+/g, " ")}\n`),
    };
    expect(documentFingerprint(reformatted)).toBe(documentFingerprint(body));

    // A single clause word is.
    const reworded = {
      ...body,
      sections: body.sections.map((section, index) =>
        index === 0
          ? {
              ...section,
              paragraphs: [...(section.paragraphs ?? []), "An added obligation."],
            }
          : section,
      ),
    };
    expect(documentFingerprint(reworded)).not.toBe(documentFingerprint(body));
    expect(isKnownFingerprint("TERMS_OF_SERVICE", "1.0", documentFingerprint(reworded))).toBe(
      false,
    );
    expect(canonicalText(reformatted)).toBe(canonicalText(body));
  });

  it("reports a record whose version was never reviewed as unknown", () => {
    const document = legalDocuments[0];
    if (!document) throw new Error("the registry must carry at least one document");

    expect(historicalFingerprint(document.code, "9.9")).toBeUndefined();
    expect(isKnownFingerprint(document.code, "9.9", document.fingerprint)).toBe(false);
    expect(isKnownFingerprint("MADE_UP_DOCUMENT", "1.0", document.fingerprint)).toBe(false);
    expect(isKnownFingerprint(document.code, "1.0", document.fingerprint)).toBe(true);
  });
});
