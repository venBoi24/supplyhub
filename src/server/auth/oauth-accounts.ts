import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { getDatabase } from "@/server/db/client";
import { logger } from "@/lib/logging/logger";

export interface NormalizedSocialProfile {
  provider: string;
  providerAccountId: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

export type SocialProfileError = "no_email" | "email_not_verified";

const MAX_NAME_LENGTH = 80;

/**
 * `users.name` is NOT NULL and a provider is allowed to send no display name, so the
 * email local part is used. It is what the person typed into their own address, it is
 * never empty once an email exists, and the account page lets them change it.
 */
export function fallbackNameFromEmail(email: string): string {
  const localPart = email.split("@")[0]?.trim() || "member";

  return localPart.slice(0, MAX_NAME_LENGTH);
}

export function normalizeGoogleProfile(input: {
  providerAccountId?: string | null;
  email?: string | null;
  emailVerified?: boolean | null;
  name?: string | null;
}): { ok: true; profile: NormalizedSocialProfile } | { ok: false; error: SocialProfileError } {
  const email = input.email?.trim().toLowerCase() ?? "";

  if (!email) {
    return { ok: false, error: "no_email" };
  }

  // Google exposes the verification state of the address it just asserted. An
  // unverified address must never be able to claim an existing account.
  if (input.emailVerified !== true) {
    return { ok: false, error: "email_not_verified" };
  }

  const providerAccountId = input.providerAccountId?.trim();

  if (!providerAccountId) {
    return { ok: false, error: "no_email" };
  }

  const name = input.name?.trim().replace(/\s+/g, " ").slice(0, MAX_NAME_LENGTH);

  return {
    ok: true,
    profile: {
      provider: "google",
      providerAccountId,
      email,
      emailVerified: true,
      name: name || fallbackNameFromEmail(email),
    },
  };
}

export interface SocialSignInResolution {
  userId: string;
  email: string;
  name: string;
  /** Provider identity has no row yet: link it only after the emailed code passes. */
  needsLink: boolean;
  /** True when this round trip created the account. */
  created: boolean;
}

async function findLinkedUserId(provider: string, providerAccountId: string): Promise<string | null> {
  const linked = await getDatabase().oAuthAccount.findUnique({
    where: { provider_providerAccountId: { provider, providerAccountId } },
    select: { userId: true },
  });

  return linked?.userId ?? null;
}

/**
 * Maps a verified provider identity onto a local account without ever granting access.
 * A new visitor gets an account immediately so there is something to attach a code to;
 * a returning email keeps its provider link unwritten until the code passes, which is the
 * agreed policy: the OTP is what proves the person controls the mailbox.
 *
 * The account type picked on /sign-up never becomes `users.role` here. Buyers are
 * CUSTOMER, and a seller or courier earns VENDOR/COURIER only through the applications
 * an administrator reviews.
 */
export async function resolveSocialSignIn(
  profile: NormalizedSocialProfile,
  intentRole?: string | null,
): Promise<SocialSignInResolution> {
  const database = getDatabase();

  const linkedUserId = await findLinkedUserId(profile.provider, profile.providerAccountId);

  if (linkedUserId) {
    return {
      userId: linkedUserId,
      email: profile.email,
      name: profile.name,
      needsLink: false,
      created: false,
    };
  }

  const existing = await database.user.findUnique({
    where: { email: profile.email },
    select: { id: true, name: true },
  });

  if (existing) {
    logger.info("auth.social.email_matched", { userId: existing.id, provider: profile.provider });

    return {
      userId: existing.id,
      email: profile.email,
      name: existing.name,
      needsLink: true,
      created: false,
    };
  }

  try {
    const created = await database.$transaction(async (transaction) => {
      const user = await transaction.user.create({
        data: {
          email: profile.email,
          name: profile.name,
          passwordHash: null,
          // The provider asserted it, and the emailed code is about to confirm it again.
          emailVerifiedAt: new Date(),
          role: "CUSTOMER",
          status: "ACTIVE",
        },
        select: { id: true, name: true, email: true },
      });

      await transaction.oAuthAccount.create({
        data: {
          userId: user.id,
          provider: profile.provider,
          providerAccountId: profile.providerAccountId,
          email: profile.email,
          emailVerified: true,
        },
      });

      return user;
    });

    logger.info("auth.social.account_created", {
      userId: created.id,
      provider: profile.provider,
      intentRole: intentRole ?? null,
    });

    return {
      userId: created.id,
      email: created.email,
      name: created.name,
      needsLink: false,
      created: true,
    };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      // Another request won the race for this email or provider id. Re-resolve rather
      // than guessing, so the session always points at the row that survived.
      logger.warn("auth.social.create_race", { provider: profile.provider });

      const racedUserId = await findLinkedUserId(profile.provider, profile.providerAccountId);
      const byEmail = racedUserId
        ? null
        : await database.user.findUnique({
            where: { email: profile.email },
            select: { id: true, name: true },
          });

      if (racedUserId) {
        return {
          userId: racedUserId,
          email: profile.email,
          name: profile.name,
          needsLink: false,
          created: false,
        };
      }

      if (byEmail) {
        return {
          userId: byEmail.id,
          email: profile.email,
          name: byEmail.name,
          needsLink: true,
          created: false,
        };
      }
    }

    throw error;
  }
}

/**
 * Called after the emailed code passes. An existing link to a different account is never
 * re-pointed: moving a provider identity between users would hand someone else's Google
 * account to this session.
 */
export async function completeSocialLink(input: {
  userId: string;
  provider: string;
  providerAccountId: string;
  email: string;
}): Promise<void> {
  const database = getDatabase();

  const existing = await database.oAuthAccount.findUnique({
    where: {
      provider_providerAccountId: {
        provider: input.provider,
        providerAccountId: input.providerAccountId,
      },
    },
    select: { userId: true },
  });

  if (existing) {
    if (existing.userId !== input.userId) {
      logger.warn("auth.social.link_conflict", {
        userId: input.userId,
        provider: input.provider,
      });
    }

    return;
  }

  try {
    await database.oAuthAccount.create({
      data: {
        userId: input.userId,
        provider: input.provider,
        providerAccountId: input.providerAccountId,
        email: input.email,
        emailVerified: true,
      },
    });

    logger.info("auth.social.linked", { userId: input.userId, provider: input.provider });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      logger.warn("auth.social.link_race", { userId: input.userId, provider: input.provider });
      return;
    }

    throw error;
  }
}
