// @vitest-environment node

import { describe, expect, it } from "vitest";

import {
  authSessionClientTiming,
  evaluateAuthSessionLiveness,
  IDLE_GRACE_MS,
  IDLE_WARNING_MS,
  idleHardExpiresAtMs,
  idleWarningAtMs,
  newAuthSessionDeadlines,
  renewedAuthSessionDeadlines,
  SESSION_ABSOLUTE_MS,
  type AuthSessionLivenessInput,
} from "@/features/auth/session-policy";

const NOW = Date.UTC(2026, 11, 17, 12, 0, 0);

function input(overrides: Partial<AuthSessionLivenessInput> = {}): AuthSessionLivenessInput {
  return {
    revokedAt: null,
    sessionVersionAtIssue: 3,
    sessionVersion: 3,
    absoluteExpiresAt: new Date(NOW + SESSION_ABSOLUTE_MS),
    idleExpiresAt: new Date(NOW + IDLE_WARNING_MS),
    pending: false,
    nowMs: NOW,
    ...overrides,
  };
}

describe("auth session policy constants", () => {
  it("uses a 5 minute warning point, a 30 second grace period and a 7 day ceiling", () => {
    expect(IDLE_WARNING_MS).toBe(5 * 60 * 1000);
    expect(IDLE_GRACE_MS).toBe(30 * 1000);
    expect(SESSION_ABSOLUTE_MS).toBe(7 * 24 * 60 * 60 * 1000);
  });

  it("gives a new session a fresh idle deadline and absolute ceiling", () => {
    const deadlines = newAuthSessionDeadlines(NOW);
    expect(deadlines.lastActivityAt.getTime()).toBe(NOW);
    expect(deadlines.idleExpiresAt.getTime()).toBe(NOW + IDLE_WARNING_MS);
    expect(deadlines.absoluteExpiresAt.getTime()).toBe(NOW + SESSION_ABSOLUTE_MS);
  });

  it("renews only activity and idle deadlines, never the absolute ceiling", () => {
    const renewed = renewedAuthSessionDeadlines(NOW + 60_000);
    expect(renewed).toEqual({
      lastActivityAt: new Date(NOW + 60_000),
      idleExpiresAt: new Date(NOW + 60_000 + IDLE_WARNING_MS),
    });
    expect("absoluteExpiresAt" in renewed).toBe(false);
  });

  it("derives warning and hard deadlines from the idle deadline", () => {
    const idle = new Date(NOW + 1000);
    expect(idleWarningAtMs(idle)).toBe(NOW + 1000);
    expect(idleHardExpiresAtMs(idle)).toBe(NOW + 1000 + IDLE_GRACE_MS);
  });
});

describe("evaluateAuthSessionLiveness", () => {
  it("is active before the idle deadline", () => {
    expect(evaluateAuthSessionLiveness(input())).toEqual({ live: true, phase: "active" });
  });

  it("warns exactly at the idle deadline and stays live through the grace window", () => {
    expect(evaluateAuthSessionLiveness(input({ nowMs: NOW + IDLE_WARNING_MS }))).toEqual({
      live: true,
      phase: "warning",
    });
    expect(
      evaluateAuthSessionLiveness(input({ nowMs: NOW + IDLE_WARNING_MS + IDLE_GRACE_MS - 1 })),
    ).toEqual({ live: true, phase: "warning" });
  });

  it("expires exactly at the end of the grace period", () => {
    expect(
      evaluateAuthSessionLiveness(input({ nowMs: NOW + IDLE_WARNING_MS + IDLE_GRACE_MS })),
    ).toEqual({ live: false, phase: "expired", reason: "idle_expired" });
  });

  it("treats a revoked row as revoked regardless of time", () => {
    expect(evaluateAuthSessionLiveness(input({ revokedAt: new Date(NOW) }))).toEqual({
      live: false,
      phase: "revoked",
      reason: "revoked",
    });
  });

  it("revokes a session whose issued version no longer matches the account", () => {
    expect(evaluateAuthSessionLiveness(input({ sessionVersion: 4 }))).toEqual({
      live: false,
      phase: "revoked",
      reason: "session_version",
    });
  });

  it("expires at the absolute ceiling even when a row is still unrevoked", () => {
    expect(
      evaluateAuthSessionLiveness(
        input({
          nowMs: NOW + SESSION_ABSOLUTE_MS,
          idleExpiresAt: new Date(NOW + SESSION_ABSOLUTE_MS + 1000),
        }),
      ),
    ).toEqual({ live: false, phase: "expired", reason: "absolute_expired" });
  });

  it("exempts a pending social sign-in from idle expiry but not from revocation or the absolute ceiling", () => {
    const wayPastIdle = NOW + IDLE_WARNING_MS + IDLE_GRACE_MS + 60_000;
    expect(evaluateAuthSessionLiveness(input({ pending: true, nowMs: wayPastIdle }))).toEqual({
      live: true,
      phase: "active",
    });
    expect(evaluateAuthSessionLiveness(input({ pending: true, revokedAt: new Date(NOW) }))).toEqual(
      { live: false, phase: "revoked", reason: "revoked" },
    );
    expect(
      evaluateAuthSessionLiveness(input({ pending: true, nowMs: NOW + SESSION_ABSOLUTE_MS })),
    ).toEqual({ live: false, phase: "expired", reason: "absolute_expired" });
  });
});

describe("authSessionClientTiming", () => {
  it("describes the idle deadline, hard deadline and server clock in ISO form", () => {
    const idle = new Date(NOW + 42_000);
    expect(authSessionClientTiming(idle, NOW)).toEqual({
      idleExpiresAt: idle.toISOString(),
      hardExpiresAt: new Date(NOW + 42_000 + IDLE_GRACE_MS).toISOString(),
      serverNow: new Date(NOW).toISOString(),
      warningMs: IDLE_WARNING_MS,
      graceMs: IDLE_GRACE_MS,
    });
  });
});
