import "server-only";

import { createHash } from "node:crypto";

import type { LegalDocumentBody, LegalSection } from "./types";

function sectionText(section: LegalSection): string {
  return [
    `# ${section.id} ${section.number}. ${section.title}`,
    ...(section.paragraphs ?? []),
    ...(section.bullets ?? []).map((bullet) => `- ${bullet}`),
    ...(section.pending ?? []).map((pending) => `~ ${pending}`),
  ].join("\n");
}

/**
 * The document as one plain string, with clause anchors and headings included so a heading edit
 * changes the fingerprint too. Whitespace is normalised: reformatting a module must not look like a
 * change to the terms a person agreed to.
 */
export function canonicalText(body: LegalDocumentBody): string {
  const parts = [
    ...body.preamble,
    ...(body.definitions ?? []).map(({ term, meaning }) => `@ ${term} :: ${meaning}`),
    ...body.sections.map(sectionText),
  ];

  return parts
    .map((part) => part.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

/**
 * SHA-256 of the English body. An acceptance record stores the version label *and* this value, so a
 * later reformatting of the module is provably not a change of terms, and a change of wording is
 * provably one.
 */
export function documentFingerprint(body: LegalDocumentBody): string {
  return createHash("sha256").update(canonicalText(body), "utf8").digest("hex");
}
