import "server-only";

import { headers } from "next/headers";
import { connection } from "next/server";
import { getToken } from "next-auth/jwt";
import { cache } from "react";

import {
  authSessionClientTiming,
  type AuthSessionClientTiming,
} from "@/features/auth/session-policy";
import { getServerEnv } from "@/lib/config/env";

import type { Actor } from "./actor";
import { auth, legacySessionId } from "./config";

const SESSION_COOKIE = "authjs.session-token";
const SECURE_SESSION_COOKIE = `__Secure-${SESSION_COOKIE}`;

/**
 * Reads this request's encrypted JWT directly. `auth()` serialises the session callback's
 * result through JSON, which drops the non-enumerable `sessionId` we attach for server callers,
 * so the row id is recovered from the same cookie the validation just checked.
 */
async function readCookieToken(): Promise<Record<string, unknown> | null> {
  const cookieHeader = (await headers()).get("cookie");
  if (!cookieHeader) return null;

  const secure = new RegExp(
    `(?:^|;\\s*)${SECURE_SESSION_COOKIE.replace(/\./g, "\\.")}(?:\\.\\d+)?=`,
  ).test(cookieHeader);
  const cookieName = secure ? SECURE_SESSION_COOKIE : SESSION_COOKIE;
  const token = await getToken({
    req: { headers: new Headers({ cookie: cookieHeader }) },
    secret: getServerEnv().AUTH_SECRET,
    secureCookie: secure,
    cookieName,
  });
  return token ? (token as Record<string, unknown>) : null;
}

/** A social session that exists but has not proved mailbox control yet. */
export interface PendingSignIn {
  userId: string;
  email: string;
  name: string;
  provider: string;
}

export interface CurrentAuthSession {
  actor: Actor | null;
  pending: PendingSignIn | null;
  /** Row id in `auth_sessions`, carried privately on the server-side session object. */
  sessionId: string | null;
  userId: string | null;
  timing: AuthSessionClientTiming | null;
}

const noSession: CurrentAuthSession = {
  actor: null,
  pending: null,
  sessionId: null,
  userId: null,
  timing: null,
};

const readSession = cache(async (): Promise<CurrentAuthSession> => {
  // Auth.js re-signs the JWT on every session read, which draws from the Web Crypto
  // RNG. Declare the request boundary so that never runs during prerendering.
  await connection();

  const session = await auth();
  const user = session?.user;

  if (!session || !user?.id) {
    return noSession;
  }

  const token = await readCookieToken();
  const sessionId = token
    ? typeof token.sid === "string" && token.sid
      ? token.sid
      : legacySessionId(user.id, token)
    : null;
  const timing =
    typeof token?.sessionIdleExpiresAt === "number"
      ? authSessionClientTiming(new Date(token.sessionIdleExpiresAt), Date.now())
      : null;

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
      sessionId,
      userId: user.id,
      timing,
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
    sessionId,
    userId: user.id,
    timing,
  };
});

export async function getCurrentAuthSession(): Promise<CurrentAuthSession> {
  return readSession();
}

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
