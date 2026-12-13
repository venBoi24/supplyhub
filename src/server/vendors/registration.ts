import "server-only";

import { slugifyCompanyName } from "@/features/vendors/onboarding";
import { getDatabase } from "@/server/db/client";
import { recordRegistrationAcceptance } from "@/server/legal/acceptance";

export interface CreateSellerAccountInput {
  readonly name: string;
  readonly email: string;
  readonly phone: string | null;
  readonly passwordHash: string;
  /** The tick beside the seller documents. Nothing else about the acceptance comes from the form. */
  readonly affirmed: boolean;
  readonly locale: string;
  /** Taken from the server clock in the request, shared with any other write in this submission. */
  readonly acceptedAt: Date;
}

export interface SellerAccountRecord {
  readonly userId: string;
  readonly vendorId: string;
  readonly slug: string;
}

/**
 * A public handle is needed the moment the vendor row exists, because every route, badge and
 * copy string in the studio reads `vendor.slug`. The shop step lets the owner replace it, so this
 * only guarantees the row is addressable while the application is still being filled in.
 */
export async function reserveProvisionalSlug(base: string): Promise<string> {
  const database = getDatabase();

  for (let attempt = 0; attempt < 40; attempt += 1) {
    const candidate = attempt === 0 ? base : `${base}-${Math.random().toString(36).slice(2, 7)}`;
    const taken = await database.vendor.findUnique({
      where: { slug: candidate },
      select: { id: true },
    });
    if (!taken) return candidate;
  }

  return `${base}-${Date.now().toString(36)}`;
}

/**
 * Account step of seller onboarding.
 *
 * Choosing "Sell on SupplyHub" has to survive the request that made the choice, so the account and
 * its application are written together: `users.role` stays `CUSTOMER` because the role is the
 * approval flag an administrator grants in `/admin/vendors` (`features/vendors/actions.ts`), while
 * the `vendors` row in `ONBOARDING` is the durable fact that this account is a seller in progress.
 * Every routing decision already reads that row — `getPostSignInDestination`, `/vendor`, and
 * `requireOnboardingAccess` — so registering and signing in later both resume on the unfinished
 * step instead of falling back to the buyer account page.
 *
 * One transaction means a half-written applicant cannot exist: if the application row fails, the
 * login account is not created either. The seller acceptance is written inside the same transaction, so
 * there is no seller application in the database that the person did not agree to bind themselves by.
 */
export async function createSellerAccount(
  input: CreateSellerAccountInput,
): Promise<SellerAccountRecord> {
  const database = getDatabase();
  // Reserved before the transaction opens: the probe is a read on the shared client, and an
  // interactive transaction holds a connection for its whole duration.
  const slug = await reserveProvisionalSlug(slugifyCompanyName(input.name));

  return database.$transaction(async (transaction) => {
    const user = await transaction.user.create({
      data: {
        name: input.name,
        email: input.email,
        phone: input.phone,
        passwordHash: input.passwordHash,
      },
      select: { id: true },
    });

    const vendor = await transaction.vendor.create({
      data: {
        ownerId: user.id,
        // The studio needs something to render as its title before step two exists. The
        // registrant's own name is the only value they have supplied so far; the company step
        // overwrites both this and `companyName`, and the shop step owns the public handle.
        name: input.name,
        slug,
        status: "ONBOARDING",
      },
      select: { id: true, slug: true },
    });

    // In the same transaction, so a seller application cannot exist without the agreement that
    // created it, and an agreement cannot exist without the application. The capacity is the row just
    // written, not a claim from the form, and nothing is written at all while the pack is unpublished.
    await recordRegistrationAcceptance(transaction, {
      subjectReference: user.id,
      flow: "SELLER_SIGN_UP",
      locale: input.locale,
      acceptedAt: input.acceptedAt,
      links: { vendorId: vendor.id },
      affirmed: input.affirmed,
    });

    return { userId: user.id, vendorId: vendor.id, slug: vendor.slug };
  });
}
