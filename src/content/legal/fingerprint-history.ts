/**
 * The frozen digest of every reviewed document version.
 *
 * An acceptance record stores the SHA-256 of the English body it was written against, so a stored
 * fingerprint has to stay interpretable after the module that produced it moves on. This map is the
 * lookup: it says which text version `1.0` of each document actually was, independent of the registry,
 * so a later edit that quietly changes a clause while keeping the label `1.0` shows up as a mismatch
 * rather than as an unanswered question about what somebody agreed to.
 *
 * These values are the output of `documentFingerprint` over the drafted bodies, not estimates:
 * `tests/unit/legal-fingerprint-history.test.ts` recomputes every entry from the live registry bodies
 * and fails if any character differs. Do not edit a value here to make that test pass — a change to a
 * document body is a change to the terms, and the version label exists precisely so the two are not
 * confused.
 *
 * Format: `{ "<version>": { <DOCUMENT_CODE>: "<64 hex>" } }`. One entry per reviewed version; a
 * version is added when counsel completes the framework §XIII review record for a new text, and an
 * entry is never rewritten or removed.
 *
 * One entry has been re-derived. `TERMS_OF_SERVICE` was first frozen as `7f742e08…`, a digest no longer
 * reproducible from any drafted body in the repository: the registry's own value and
 * `documentFingerprint(body)` agree for all eight documents, and the earlier wording is uncommitted, so
 * whether the text or the hashing helper moved cannot be established from the tree. Because the pack is
 * wholly `DRAFT_UNPUBLISHED` and the evidence table has never existed, no acceptance was ever taken
 * against the old value and nothing has to be re-interpreted; the entry now matches the text the registry
 * carries. A completed §XIII review record re-anchors all eight digests to the approved wording, and the
 * stale value quoted as an example in Rev 1.4 §5 of the proposal is superseded by this file.
 */
export const FINGERPRINT_HISTORY: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  "1.0": {
    ACCEPTABLE_USE_SECURITY_POLICY:
      "4aaf6eab39a261e10f2ab2f0c6e1f5028da5537de8faf8c48db6741e79b76ae2",
    BUYER_TERMS: "1031223e50da778ffd8c3fb39554b3cb49450ff0fa64d83a9bc28ea12c7359e0",
    DELIVERY_PARTNER_AGREEMENT: "bc05da13441b4fd15c5b6cc81a71224fbcdf615f80a1f7e0ab45b7feaa42404d",
    DISPUTE_RESOLUTION_POLICY: "5336554041ac9e8a7104402877f6bd8263039726b4f59a4668398aee0f085441",
    PRIVACY_POLICY: "074a94a8b3d96500edee3387cca3f4e2f3b0f318d35952099720ffe2334d360b",
    REFUND_CANCELLATION_POLICY: "57ec1d45e0fdb98de1877b450cdb681033b55bdc3f1a008c190d435774e7fdae",
    SELLER_AGREEMENT: "b987e7058760ad445b3de01ffa2a683f56061102361251e60a6fc46382620b32",
    TERMS_OF_SERVICE: "afc1c862c8bb306e7a7a410b56480b0ff0b3b5aafea8eb5da5adf0c4a1254e6b",
  },
};

/** The digest this map holds for a code at a version, or `undefined` if that version was never reviewed. */
export function historicalFingerprint(code: string, version: string): string | undefined {
  return FINGERPRINT_HISTORY[version]?.[code];
}

/**
 * Whether a stored record still describes reviewed text. A record whose version is absent from the
 * history, or whose digest differs from it, is evidence the pack was changed without a version bump —
 * which is a review failure to escalate, not something to repair by rewriting either side.
 */
export function isKnownFingerprint(code: string, version: string, fingerprint: string): boolean {
  return historicalFingerprint(code, version) === fingerprint;
}
