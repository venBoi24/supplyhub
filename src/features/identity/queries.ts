import "server-only";

import { getDatabase } from "@/server/db/client";

/**
 * The account shell's single source of identity facts. `passwordHash` is read only to
 * answer `hasPassword` — the hash itself never leaves this function, because a settings
 * screen must be able to tell a Google-only account from one that has a password to
 * change without shipping the secret into the React payload.
 */
export async function getAccountProfile(userId: string) {
  const account = await getDatabase().user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      role: true,
      status: true,
      emailVerifiedAt: true,
      createdAt: true,
      passwordHash: true,
      vendor: {
        select: {
          id: true,
          name: true,
          slug: true,
          status: true,
          createdAt: true,
        },
      },
    },
  });

  if (!account) {
    return null;
  }

  const { passwordHash, ...profile } = account;

  return { ...profile, hasPassword: Boolean(passwordHash) };
}
