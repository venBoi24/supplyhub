// @vitest-environment node

import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { LOCALES, type Locale } from "@/i18n/config";

/**
 * The acceptance vocabulary is the part of this feature a user actually reads, and it is the part a
 * translation gap would hide: a Swahili buyer offered an English "I have read and accept…" was never asked
 * the question the record claims they answered. `tests/unit/i18n.test.ts` already fails on any key present
 * in one dictionary and missing from another, so this suite covers what key parity cannot see — that every
 * shipped key is real in every language, keeps its placeholders, and is written in that language's script.
 */

type Dictionary = Record<string, Record<string, string>>;

const root = resolve(process.cwd(), "src/i18n/messages");
const dictionaries = Object.fromEntries(
  LOCALES.map((locale) => [
    locale,
    JSON.parse(readFileSync(join(root, `${locale}.json`), "utf8")) as Dictionary,
  ]),
) as Record<Locale, Dictionary>;

const ARABIC = /[؀-ۿ]/;
const HAN = /[㐀-鿿]/;

/** English is the reference every comparison is made against; a missing section is a broken fixture. */
function legal(locale: Locale): Record<string, string> {
  const section = dictionaries[locale].legal;
  if (!section) throw new Error(`${locale}.json has no legal section`);

  return section;
}

/** The strings this feature introduced: the offer, its states, and the status it has to state honestly. */
const featureKeys = Object.keys(legal("en")).filter((key) =>
  /^(accept|statusPublished|publishedNotice|centerMixed)/.test(key),
);

function placeholders(value: string) {
  return (value.match(/\{[a-zA-Z]+\}/g) ?? []).sort().join(",");
}

describe("the acceptance vocabulary", () => {
  it("carries the whole offer in every dictionary", () => {
    expect(featureKeys.length).toBeGreaterThanOrEqual(18);

    for (const key of featureKeys) {
      for (const locale of LOCALES) {
        const value = legal(locale)[key];
        expect(typeof value, `${locale}/${key}`).toBe("string");
        expect((value ?? "").trim(), `${locale}/${key}`).not.toBe("");
      }
    }
  });

  it("keeps every placeholder that the code passes", () => {
    // The translator leaves an unknown token in the sentence, so a dropped {label} would print as literal
    // braces beside a checkbox rather than name the document it agrees to.
    for (const key of featureKeys) {
      const reference = placeholders(legal("en")[key] ?? "");

      for (const locale of LOCALES) {
        expect(placeholders(legal(locale)[key] ?? ""), `${locale}/${key}`).toBe(reference);
      }
    }

    expect(placeholders(legal("en").acceptCheckbox ?? "")).toBe("{label}");
    expect(placeholders(legal("en").acceptVersion ?? "")).toBe("{version}");
    expect(placeholders(legal("en").centerMixedBody ?? "")).toBe("{count}");
  });

  it("is written in the language it claims, not copied from English", () => {
    // "Version" is the same word in French; everything else a person reads about agreeing has to have been
    // translated, and a string that arrived as mojibake or question marks is not a label.
    const identicalToEnglish = new Set(["acceptVersion"]);

    for (const key of featureKeys) {
      for (const locale of LOCALES.filter((entry) => entry !== "en")) {
        const value = legal(locale)[key] ?? "";
        expect(value.trim(), `${locale}/${key}`).not.toBe("");
        expect(value, `${locale}/${key}`).not.toMatch(/^\?+$/);

        if (!identicalToEnglish.has(key)) {
          expect(value, `${locale}/${key}`).not.toBe(legal("en")[key]);
        }
      }
    }

    for (const key of featureKeys) {
      expect(legal("ar")[key], key).toMatch(ARABIC);
      expect(legal("zh")[key], key).toMatch(HAN);
    }
  });

  it("resolves every legal key the source asks the translator for", () => {
    const used = new Set<string>();

    for (const entry of readdirSync(resolve(process.cwd(), "src"), {
      recursive: true,
      encoding: "utf8",
      withFileTypes: true,
    })) {
      if (!entry.isFile() || !/\.(ts|tsx)$/.test(entry.name)) continue;
      const source = readFileSync(join(entry.parentPath, entry.name), "utf8");
      // Only translation calls: `legal.acceptance.recorded` and its neighbours are log event names.
      for (const match of source.matchAll(/\bt\(\s*["`](legal\.[A-Za-z0-9_.]+)["`]/g)) {
        used.add(match[1] ?? "");
      }
    }

    expect(used.size).toBeGreaterThan(0);

    for (const key of used) {
      for (const locale of LOCALES) {
        const leaf = key
          .split(".")
          .reduce<unknown>(
            (node, part) =>
              node && typeof node === "object"
                ? (node as Record<string, unknown>)[part]
                : undefined,
            dictionaries[locale],
          );
        expect(typeof leaf, `${locale}/${key}`).toBe("string");
      }
    }
  });
});
