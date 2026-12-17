import "server-only";

import { getDatabase } from "@/server/db/client";
import {
  evaluateAuthSessionLiveness,
  newAuthSessionDeadlines,
  renewedAuthSessionDeadlines,
  type AuthSessionLiveness,
} from "@/features/auth/session-policy";

export interface AuthSessionRecord {
  id: string;
  userId: string;
  sessionVersionAtIssue: number;
  createdAt: Date;
  lastActivityAt: Date;
  idleExpiresAt: Date;
  absoluteExpiresAt: Date;
  revokedAt: Date | null;
  revokedReason: string | null;
}

export type ValidateAuthSessionResult =
  | { valid: true; session: AuthSessionRecord; liveness: AuthSessionLiveness }
  | { valid: false; reason: NonNullable<AuthSessionLiveness["reason"]> };

const sessionSelect = {
  id: true,
  userId: true,
  sessionVersionAtIssue: true,
  createdAt: true,
  lastActivityAt: true,
  idleExpiresAt: true,
  absoluteExpiresAt: true,
  revokedAt: true,
  revokedReason: true,
} as const;

export async function createAuthSession(input: {
  userId: string;
  sessionVersion: number;
  now?: Date;
}): Promise<AuthSessionRecord> {
  const nowMs = (input.now ?? new Date()).getTime();
  const deadlines = newAuthSessionDeadlines(nowMs);

  return getDatabase().authSession.create({
    data: {
      userId: input.userId,
      sessionVersionAtIssue: input.sessionVersion,
      ...deadlines,
    },
    select: sessionSelect,
  });
}

/**
 * Gives a pre-migration cookie without `sid` one stable row keyed by a value derived from its
 * encrypted contents. Repeated reads of the same cookie therefore share one row, and revoking that
 * row really ends that token; `validateAuthSession` still checks the row belongs to the token's user.
 */
export async function adoptLegacyAuthSession(input: {
  id: string;
  userId: string;
  sessionVersion: number;
  now?: Date;
}): Promise<AuthSessionRecord> {
  const nowMs = (input.now ?? new Date()).getTime();
  const deadlines = newAuthSessionDeadlines(nowMs);

  return getDatabase().authSession.upsert({
    where: { id: input.id },
    create: {
      id: input.id,
      userId: input.userId,
      sessionVersionAtIssue: input.sessionVersion,
      ...deadlines,
    },
    update: {},
    select: sessionSelect,
  });
}

async function revokeExpiredRow(
  sessionId: string,
  reason: "idle_timeout" | "session_version" | "account_inactive" | "absolute_expired",
  now: Date,
): Promise<void> {
  await getDatabase().authSession.updateMany({
    where: { id: sessionId, revokedAt: null },
    data: { revokedAt: now, revokedReason: reason },
  });
}

/**
 * Re-checks the database row that owns this encrypted JWT's `sid` on every session read.
 * Expired rows are marked revoked lazily so a copied cookie cannot outlive its server record.
 */
export async function validateAuthSession(input: {
  sessionId: string;
  userId: string;
  sessionVersion: number;
  pending: boolean;
  activate: boolean;
  now?: Date;
}): Promise<ValidateAuthSessionResult> {
  const now = input.now ?? new Date();
  const nowMs = now.getTime();
  const database = getDatabase();
  let session = await database.authSession.findUnique({
    where: { id: input.sessionId },
    select: sessionSelect,
  });

  if (!session || session.userId !== input.userId) {
    return { valid: false, reason: "revoked" };
  }

  if (input.activate && !session.revokedAt) {
    const deadlines = renewedAuthSessionDeadlines(nowMs);
    session = await database.authSession.update({
      where: { id: session.id },
      data: deadlines,
      select: sessionSelect,
    });
  }

  const liveness = evaluateAuthSessionLiveness({
    revokedAt: session.revokedAt,
    sessionVersionAtIssue: session.sessionVersionAtIssue,
    sessionVersion: input.sessionVersion,
    absoluteExpiresAt: session.absoluteExpiresAt,
    idleExpiresAt: session.idleExpiresAt,
    pending: input.pending,
    nowMs,
  });

  if (!liveness.live) {
    const reason =
      liveness.reason === "session_version"
        ? "session_version"
        : liveness.reason === "idle_expired"
          ? "idle_timeout"
          : liveness.reason === "absolute_expired"
            ? "absolute_expired"
            : null;
    if (reason && !session.revokedAt) {
      await revokeExpiredRow(session.id, reason, now);
    }
    return {
      valid: false,
      reason: liveness.reason ?? "revoked",
    };
  }

  return { valid: true, session, liveness };
}

export async function readAuthSession(sessionId: string): Promise<AuthSessionRecord | null> {
  return getDatabase().authSession.findUnique({
    where: { id: sessionId },
    select: sessionSelect,
  });
}

/** Renews the idle deadline only from an authenticated server-verified action endpoint. */
export async function renewAuthSession(input: {
  sessionId: string;
  userId: string;
  now?: Date;
}): Promise<
  | { ok: true; session: AuthSessionRecord; liveness: AuthSessionLiveness }
  | { ok: false; reason: string }
> {
  const now = input.now ?? new Date();
  const database = getDatabase();
  const session = await database.authSession.findUnique({
    where: { id: input.sessionId },
    select: sessionSelect,
  });

  if (!session || session.userId !== input.userId) {
    return { ok: false, reason: "unauthenticated" };
  }

  const user = await database.user.findUnique({
    where: { id: input.userId },
    select: { status: true, sessionVersion: true },
  });

  if (!user || user.status !== "ACTIVE") {
    return { ok: false, reason: "unauthenticated" };
  }

  const liveness = evaluateAuthSessionLiveness({
    revokedAt: session.revokedAt,
    sessionVersionAtIssue: session.sessionVersionAtIssue,
    sessionVersion: user.sessionVersion,
    absoluteExpiresAt: session.absoluteExpiresAt,
    idleExpiresAt: session.idleExpiresAt,
    pending: false,
    nowMs: now.getTime(),
  });

  if (!liveness.live) {
    const reason =
      liveness.reason === "idle_expired"
        ? "idle_timeout"
        : liveness.reason === "session_version"
          ? "session_version"
          : liveness.reason === "absolute_expired"
            ? "absolute_expired"
            : null;
    if (reason && !session.revokedAt) {
      await database.authSession.updateMany({
        where: { id: session.id, revokedAt: null },
        data: { revokedAt: now, revokedReason: reason },
      });
    }
    return { ok: false, reason: liveness.reason ?? "revoked" };
  }

  const updated = await database.authSession.update({
    where: { id: session.id },
    data: renewedAuthSessionDeadlines(now.getTime()),
    select: sessionSelect,
  });

  return {
    ok: true,
    session: updated,
    liveness: { live: true, phase: "active" },
  };
}

export async function revokeCurrentAuthSession(input: {
  sessionId: string;
  userId: string;
  reason?: string;
}): Promise<{ ok: true }> {
  await getDatabase().authSession.updateMany({
    where: { id: input.sessionId, userId: input.userId, revokedAt: null },
    data: {
      revokedAt: new Date(),
      revokedReason: (input.reason ?? "sign_out").slice(0, 40),
    },
  });
  return { ok: true };
}

export async function revokeAllAuthSessionsForUser(input: {
  userId: string;
  reason?: string;
}): Promise<{ ok: true; revoked: number }> {
  const now = new Date();
  const reason = (input.reason ?? "sign_out_all").slice(0, 40);
  const revoked = await getDatabase().$transaction(async (transaction) => {
    const sessions = await transaction.authSession.updateMany({
      where: { userId: input.userId, revokedAt: null },
      data: { revokedAt: now, revokedReason: reason },
    });
    await transaction.user.update({
      where: { id: input.userId },
      data: { sessionVersion: { increment: 1 } },
    });
    return sessions.count;
  });
  return { ok: true, revoked };
}

export async function revokeSessionsForUserOnPasswordChange(userId: string): Promise<void> {
  await getDatabase().authSession.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date(), revokedReason: "password_changed" },
  });
}
