/**
 * The naming rule shared by the acceptance controls and the server actions that read them.
 *
 * It lives apart from the actions module because a `"use server"` file may only export async functions,
 * and because a client form has to build the same names the server expects without importing server code.
 * One control per document, and the document's code is the control's identity, so a tick always says
 * exactly which document it agrees to.
 */

export const LEGAL_ACCEPTANCE_FIELD = "legalAcceptance";

export function legalAcceptanceTickName(code: string): string {
  return `${LEGAL_ACCEPTANCE_FIELD}:${code}`;
}

/** The codes this submission affirms. Codes outside the registry are dropped by the writer, not trusted. */
export function readLegalAcceptanceTicks(formData: FormData): Set<string> {
  const prefix = `${LEGAL_ACCEPTANCE_FIELD}:`;
  const ticked = new Set<string>();

  for (const key of formData.keys()) {
    if (typeof key === "string" && key.startsWith(prefix)) {
      ticked.add(key.slice(prefix.length));
    }
  }

  return ticked;
}

/**
 * One document offered for acceptance, as the server computed it. `labelKey` rather than a string so the
 * control renders in the reader's own language, and `fingerprintLabel` rather than the digest because a
 * page has no reason to ship the stored value to a browser.
 */
export interface LegalAcceptanceControl {
  code: string;
  labelKey: string;
  title: string;
  version: string;
  slug: string;
  fingerprintLabel: string;
}
