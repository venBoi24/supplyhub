import type { Actor } from "@/server/auth/actor";

/**
 * One rule for every SupplyHub brand link: a signed-in buyer opened the marketplace to use it,
 * so the logo takes them to their account instead of the landing page that sold them the idea.
 * Guests still land on the storefront. Resolved on the server from the session, so the markup
 * arrives already correct and nothing shifts when the page hydrates.
 */
export function brandHref(actor: Actor | null): string {
  return actor ? "/account" : "/";
}
