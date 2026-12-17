export const IDLE_WARNING_MS = 5 * 60 * 1000;
export const IDLE_GRACE_MS = 30 * 1000;
export const SESSION_ABSOLUTE_MS = 7 * 24 * 60 * 60 * 1000;

export type AuthSessionPhase = "active" | "warning" | "expired" | "revoked";

export interface AuthSessionLivenessInput {
  revokedAt: Date | null;
  sessionVersionAtIssue: number;
  sessionVersion: number;
  absoluteExpiresAt: Date;
  idleExpiresAt: Date;
  /** Temporary social sign-in sessions are not subject to the marketplace idle deadline. */
  pending: boolean;
  nowMs: number;
}

export interface AuthSessionLiveness {
  live: boolean;
  phase: AuthSessionPhase;
  reason?: "revoked" | "session_version" | "absolute_expired" | "idle_expired";
}

export function newAuthSessionDeadlines(nowMs: number) {
  return {
    lastActivityAt: new Date(nowMs),
    idleExpiresAt: new Date(nowMs + IDLE_WARNING_MS),
    absoluteExpiresAt: new Date(nowMs + SESSION_ABSOLUTE_MS),
  };
}

export function renewedAuthSessionDeadlines(nowMs: number) {
  return {
    lastActivityAt: new Date(nowMs),
    idleExpiresAt: new Date(nowMs + IDLE_WARNING_MS),
  };
}

export function idleWarningAtMs(idleExpiresAt: Date): number {
  return idleExpiresAt.getTime();
}

export function idleHardExpiresAtMs(idleExpiresAt: Date): number {
  return idleExpiresAt.getTime() + IDLE_GRACE_MS;
}

export function evaluateAuthSessionLiveness(input: AuthSessionLivenessInput): AuthSessionLiveness {
  if (input.revokedAt) {
    return { live: false, phase: "revoked", reason: "revoked" };
  }

  if (input.sessionVersionAtIssue !== input.sessionVersion) {
    return { live: false, phase: "revoked", reason: "session_version" };
  }

  if (input.nowMs >= input.absoluteExpiresAt.getTime()) {
    return { live: false, phase: "expired", reason: "absolute_expired" };
  }

  if (input.pending) {
    return { live: true, phase: "active" };
  }

  if (input.nowMs >= idleHardExpiresAtMs(input.idleExpiresAt)) {
    return { live: false, phase: "expired", reason: "idle_expired" };
  }

  if (input.nowMs >= idleWarningAtMs(input.idleExpiresAt)) {
    return { live: true, phase: "warning" };
  }

  return { live: true, phase: "active" };
}

export interface AuthSessionClientTiming {
  idleExpiresAt: string;
  hardExpiresAt: string;
  serverNow: string;
  warningMs: number;
  graceMs: number;
}

export function authSessionClientTiming(
  idleExpiresAt: Date,
  nowMs: number,
): AuthSessionClientTiming {
  return {
    idleExpiresAt: idleExpiresAt.toISOString(),
    hardExpiresAt: new Date(idleHardExpiresAtMs(idleExpiresAt)).toISOString(),
    serverNow: new Date(nowMs).toISOString(),
    warningMs: IDLE_WARNING_MS,
    graceMs: IDLE_GRACE_MS,
  };
}
