import "server-only";

import type { LegalActorRole } from "@/generated/prisma/enums";
import { legalDocuments, type PublishedLegalDocument } from "@/content/legal/registry";

/**
 * The document set a capacity has to accept, derived from the registry and nowhere else.
 *
 * The registry's `appliesTo` is the single statement of who each document binds, so a new document
 * joins the acceptance flow by being written into `registry.ts` and nothing else. A second list here
 * would be a second source of truth able to disagree with the text people are shown.
 */

export interface RequiredLegalDocument {
  code: string;
  version: string;
  status: PublishedLegalDocument["status"];
  slug: string;
  title: string;
  labelKey: string;
  fingerprint: string;
}

/** Exactly the drafted documents whose `appliesTo` names this role, in a stable order. */
export function documentsRequiredFor(role: LegalActorRole): RequiredLegalDocument[] {
  return legalDocuments
    .filter((document) => (document.appliesTo as readonly string[]).includes(role))
    .map((document) => ({
      code: document.code,
      version: document.version,
      status: document.status,
      slug: document.slug,
      title: document.title,
      labelKey: document.labelKey,
      fingerprint: document.fingerprint,
    }))
    .sort((left, right) => left.code.localeCompare(right.code));
}

/** A role no drafted document binds has no acceptance set, and an acceptance set is never invented. */
export function hasLegalRequirements(role: LegalActorRole): boolean {
  return documentsRequiredFor(role).length > 0;
}

/**
 * Publication is what makes a document acceptable at all (§8.3). Everything in the pack is
 * `DRAFT_UNPUBLISHED` until counsel completes the framework's §XIII review record, so this is false
 * for all of them today and the feature is inert rather than permissive.
 */
export function isPublishedLegalDocument(code: string): boolean {
  return findLegalDocumentByCode(code)?.status === "PUBLISHED";
}

/** Registry lookup by the code stored in an acceptance record, not by the URL slug. */
export function findLegalDocumentByCode(code: string): PublishedLegalDocument | undefined {
  return legalDocuments.find((document) => document.code === code);
}

export type { PublishedLegalDocument };
