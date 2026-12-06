import "server-only";

import { connection } from "next/server";
import { cache } from "react";

import type { Actor } from "./actor";
import { auth } from "./config";

/** A social session that exists but has not proved mailbox control yet. */
export interface PendingSignIn {
  userId: string;
  email: string;
  name: string;
  provider: string;
}

interface SessionState {
  actor: Actor | null;
  pending: PendingSignIn | null;
}

const noSession: SessionState = { actor: null, pending: null };

const readSession = cache(async (): Promise<SessionState> => {
  // Auth.js re-signs the JWT on every session read, which draws from the Web Crypto
  // RNG. Declare the request boundary so that never runs during prerendering.
  await connection();

  const session = await auth();
  const user = session?.user;

  if (!user?.id) {
    return noSession;
  }

  if (user.signInPending) {
    // Deliberately not an actor: a session waiting for its code is treated as signed out
    // by every caller of getSessionActor, so a forgotten guard cannot leak an account.
    return {
      actor: null,
      pending: {
        userId: user.id,
        email: user.email ?? "",
        name: user.name ?? "",
        provider: user.socialProvider ?? "google",
      },
    };
  }

  return {
    actor: {
      id: user.id,
      name: user.name ?? "",
      email: user.email ?? "",
      role: user.role,
      status: user.status,
      vendor:
        user.vendorId && user.vendorStatus
          ? {
              id: user.vendorId,
              status: user.vendorStatus,
              verificationStatus: user.vendorVerificationStatus ?? "PENDING",
            }
          : null,
    },
    pending: null,
  };
});

export async function getSessionActor(): Promise<Actor | null> {
  return (await readSession()).actor;
}

/**
 * Only the verification flow may act on a pending session. Anything else must go through
 * requireActor, which sends these visitors back to /verify-sign-in.
 */
export async function getPendingSignIn(): Promise<PendingSignIn | null> {
  return (await readSession()).pending;
}
