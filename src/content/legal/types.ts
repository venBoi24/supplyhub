/**
 * Shapes for legal document content.
 *
 * The text lives in version-controlled modules instead of the database so a counsel's edit is a
 * reviewable Git diff rather than an untraceable row change. A person's acceptance still has to
 * prove *which words they saw*, so each body is hashed into a fingerprint that an acceptance record
 * can store alongside the version label.
 */

export type LegalActorRole = "BUYER" | "SELLER" | "SELLER_MANAGED_AGENT" | "INDEPENDENT_AGENT";

/**
 * `DRAFT_UNPUBLISHED` until a qualified Tanzanian lawyer signs the pack off (framework §XIII).
 * Nothing in the application may set `PUBLISHED` on its own; the status exists so the gate is
 * expressible instead of implied by a page's presence.
 */
export type LegalDocumentStatus = "DRAFT_UNPUBLISHED" | "PUBLISHED";

/** `NOT_STARTED` keeps an undrafted document on the index as a fact, never as a dead link. */
export type LegalDocumentAvailability = "AVAILABLE" | "NOT_STARTED";

export interface LegalDefinition {
  term: string;
  meaning: string;
}

export interface LegalSection {
  /**
   * Anchor id, and the clause's stable identity: renaming a heading must not silently become a
   * different clause for the purposes of a future version comparison.
   */
  id: string;
  /** Numbered the way the approved framework numbers it, so counsel can cross-reference. */
  number: number;
  title: string;
  paragraphs?: readonly string[];
  bullets?: readonly string[];
  /**
   * A legal or business decision the approved framework leaves open. It is displayed as pending
   * and never filled in with a plausible-sounding answer.
   */
  pending?: readonly string[];
}

export interface LegalDocumentBody {
  preamble: readonly string[];
  definitions?: readonly LegalDefinition[];
  sections: readonly LegalSection[];
}

export interface LegalDocument {
  code: string;
  slug: string;
  title: string;
  /** One line for the index and for a future acceptance checkbox label. */
  summary: string;
  version: string;
  status: LegalDocumentStatus;
  /** The framework's own preparation date — the only real date these drafts carry. */
  preparedOn: string;
  /**
   * `null` while publication is gated on legal review. An invented effective date would make a
   * draft look binding.
   */
  effectiveFrom: string | null;
  /** Where the approved text came from, so a reviewer can find the source clause. */
  source: string;
  appliesTo: readonly LegalActorRole[];
  body: LegalDocumentBody | null;
}
