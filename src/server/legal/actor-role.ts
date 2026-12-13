import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import type { LegalAcceptanceSource, LegalActorRole, UserRole } from "@/generated/prisma/enums";

/**
 * The one function that decides which capacity an acceptance is made in, and therefore which
 * documents it covers.
 *
 * A capacity is never read out of a request: it comes from the session's own account role and from
 * the actor's `vendors` and `courier_profiles` rows. A buyer cannot accept seller terms to skip a
 * later step, and a courier who belongs to a seller is bound by the seller-managed document rather
 * than the independent one, which is a fact about their profile rather than a preference.
 */

/** Which capacity rows back the claim. `null` means the row was read and is absent; `undefined` means it was never read. */
export interface LegalCapacityLinks {
  vendorId?: string | null;
  courierVendorId?: string | null;
}

export class UnsupportedCapacityError extends Error {
  readonly code = "unsupported-legal-capacity";

  constructor(readonly reason: string) {
    super(reason);
    this.name = "UnsupportedCapacityError";
  }
}

export function isUnsupportedCapacityError(error: unknown): error is UnsupportedCapacityError {
  return error instanceof UnsupportedCapacityError;
}

/**
 * The account roles no drafted document binds: an administrator acts for the platform rather than as
 * a party to it, and a delivery company is a counterparty whose drivers accept individually. Neither
 * gets a checkbox, and neither can be accepted on behalf of anyone (§14 R5).
 */
const NO_DRAFTED_DOCUMENT: readonly UserRole[] = ["ADMIN", "DELIVERY_COMPANY"];

export function legalActorRoleFor(input: {
  userRole?: UserRole;
  flow?: LegalAcceptanceSource;
  links?: LegalCapacityLinks;
}): LegalActorRole {
  const links = input.links ?? {};

  switch (input.flow) {
    case "BUYER_SIGN_UP":
      return "BUYER";
    case "SELLER_SIGN_UP":
    case "SELLER_VERIFICATION":
      if (links.vendorId === undefined) {
        throw new UnsupportedCapacityError("seller-capacity-unread");
      }
      if (links.vendorId === null) {
        throw new UnsupportedCapacityError("seller-capacity-unverified");
      }
      return "SELLER";
    case "COURIER_APPLICATION":
      if (links.courierVendorId === undefined) {
        throw new UnsupportedCapacityError("courier-capacity-unread");
      }
      return links.courierVendorId === null ? "INDEPENDENT_AGENT" : "SELLER_MANAGED_AGENT";
    case "ACCOUNT_SETTINGS":
      // The current capacity of an existing account, derived below from its own rows.
      break;
    default:
      break;
  }

  if (!input.userRole) {
    throw new UnsupportedCapacityError("no-account-role");
  }

  if (NO_DRAFTED_DOCUMENT.includes(input.userRole)) {
    throw new UnsupportedCapacityError("no-drafted-document-for-capacity");
  }

  switch (input.userRole) {
    case "CUSTOMER":
      return "BUYER";
    case "VENDOR":
      if (links.vendorId === undefined) {
        throw new UnsupportedCapacityError("seller-capacity-unread");
      }
      if (links.vendorId === null) {
        throw new UnsupportedCapacityError("seller-capacity-unverified");
      }
      return "SELLER";
    case "COURIER":
      if (links.courierVendorId === undefined) {
        throw new UnsupportedCapacityError("courier-capacity-unread");
      }
      return links.courierVendorId === null ? "INDEPENDENT_AGENT" : "SELLER_MANAGED_AGENT";
    default:
      throw new UnsupportedCapacityError("no-drafted-document-for-capacity");
  }
}

/**
 * The capacity a flow always creates, for the moment its form is rendered — before the row that
 * establishes the capacity exists.
 *
 * This is a different question from the one `legalActorRoleFor` answers. There, a claimed seller or
 * courier capacity has to be backed by the actor's own row, because the claim arrives over the wire.
 * Here the capacity is a constant of the server's own flow, chosen by the code path, so there is nothing
 * to verify yet; the writer still re-checks the row inside the transaction it is about to commit.
 */
export function legalCapacityForFlow(
  flow: LegalAcceptanceSource,
  links: LegalCapacityLinks = {},
): LegalActorRole {
  switch (flow) {
    case "BUYER_SIGN_UP":
      return "BUYER";
    case "SELLER_SIGN_UP":
    case "SELLER_VERIFICATION":
      return "SELLER";
    case "COURIER_APPLICATION":
      if (links.courierVendorId === undefined) {
        throw new UnsupportedCapacityError("courier-capacity-unread");
      }

      return links.courierVendorId === null ? "INDEPENDENT_AGENT" : "SELLER_MANAGED_AGENT";
    case "ACCOUNT_SETTINGS":
      throw new UnsupportedCapacityError("account-settings-needs-an-account");
  }
}

/** Reads the actor's own capacity rows, so a claimed role can be confirmed rather than believed. */
export async function legalCapacityLinksFor(
  client: Prisma.TransactionClient,
  userId: string,
): Promise<Required<LegalCapacityLinks>> {
  const [vendor, courierProfile] = await Promise.all([
    client.vendor.findUnique({ where: { ownerId: userId }, select: { id: true } }),
    client.courierProfile.findUnique({ where: { userId }, select: { vendorId: true } }),
  ]);

  return { vendorId: vendor?.id ?? null, courierVendorId: courierProfile?.vendorId ?? null };
}

/**
 * The verified form used by self-service acceptance: the capacity is derived from the actor's account
 * role and the rows they own, read here rather than supplied by the caller.
 */
export async function resolveLegalActorRole(
  client: Prisma.TransactionClient,
  actor: { id: string; role: UserRole },
  flow: LegalAcceptanceSource = "ACCOUNT_SETTINGS",
): Promise<{ role: LegalActorRole; links: Required<LegalCapacityLinks> }> {
  const links = await legalCapacityLinksFor(client, actor.id);

  return { role: legalActorRoleFor({ userRole: actor.role, flow, links }), links };
}
