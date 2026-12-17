// @vitest-environment node

import "dotenv/config";

import { PrismaPg } from "@prisma/adapter-pg";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { PrismaClient } from "@/generated/prisma/client";

const dbHolder = vi.hoisted(() => ({ current: null as PrismaClient | null }));

vi.mock("@/server/db/client", () => ({ getDatabase: () => dbHolder.current }));

import {
  adoptLegacyAuthSession,
  createAuthSession,
  readAuthSession,
  renewAuthSession,
  revokeAllAuthSessionsForUser,
  revokeCurrentAuthSession,
  revokeSessionsForUserOnPasswordChange,
  validateAuthSession,
} from "@/server/auth/auth-sessions";
import {
  IDLE_GRACE_MS,
  IDLE_WARNING_MS,
  SESSION_ABSOLUTE_MS,
} from "@/features/auth/session-policy";

const connectionString = process.env.TEST_DATABASE_URL;
const NOW = Date.UTC(2026, 11, 17, 12, 0, 0);

describe.runIf(Boolean(connectionString))("auth sessions against PostgreSQL", () => {
  const database = new PrismaClient({
    adapter: new PrismaPg({ connectionString, max: 5 }),
    log: ["error"],
  });
  dbHolder.current = database;

  const userIds: string[] = [];
  let userId = "";
  let otherUserId = "";

  async function createUser(label: string) {
    const user = await database.user.create({
      data: {
        email: `auth-session-${label}-${randomUUID()}@example.com`,
        name: `Auth Session ${label}`,
      },
      select: { id: true, sessionVersion: true },
    });
    userIds.push(user.id);
    return user.id;
  }

  beforeAll(async () => {
    userId = await createUser("primary");
    otherUserId = await createUser("other");
  });

  beforeEach(async () => {
    await database.authSession.deleteMany({ where: { userId: { in: userIds } } });
    await database.user.update({
      where: { id: userId },
      data: { status: "ACTIVE", sessionVersion: 0 },
    });
    await database.user.update({
      where: { id: otherUserId },
      data: { status: "ACTIVE", sessionVersion: 0 },
    });
  });

  afterAll(async () => {
    await database.authSession.deleteMany({ where: { userId: { in: userIds } } });
    await database.user.deleteMany({ where: { id: { in: userIds } } });
    await database.$disconnect();
  });

  async function newSession(nowMs = NOW, version = 0) {
    return createAuthSession({ userId, sessionVersion: version, now: new Date(nowMs) });
  }

  describe("issuing", () => {
    it("creates a row with the five-minute idle deadline and seven-day ceiling", async () => {
      const session = await newSession();

      expect(session.userId).toBe(userId);
      expect(session.sessionVersionAtIssue).toBe(0);
      expect(session.lastActivityAt.getTime()).toBe(NOW);
      expect(session.idleExpiresAt.getTime()).toBe(NOW + IDLE_WARNING_MS);
      expect(session.absoluteExpiresAt.getTime()).toBe(NOW + SESSION_ABSOLUTE_MS);
      expect(session.revokedAt).toBeNull();
      expect(session.revokedReason).toBeNull();
    });

    it("adopts a legacy sid-less token once under a stable id", async () => {
      const legacyId = randomUUID();
      const first = await adoptLegacyAuthSession({
        id: legacyId,
        userId,
        sessionVersion: 0,
        now: new Date(NOW),
      });
      const second = await adoptLegacyAuthSession({
        id: legacyId,
        userId,
        sessionVersion: 0,
        now: new Date(NOW + 60_000),
      });

      expect(second.id).toBe(first.id);
      expect(second.createdAt.getTime()).toBe(first.createdAt.getTime());
      expect(second.idleExpiresAt.getTime()).toBe(first.idleExpiresAt.getTime());
      expect(await database.authSession.count({ where: { id: legacyId } })).toBe(1);
    });
  });

  describe("validating", () => {
    it("accepts a live session and returns the server row without moving deadlines", async () => {
      const session = await newSession();

      const result = await validateAuthSession({
        sessionId: session.id,
        userId,
        sessionVersion: 0,
        pending: false,
        activate: false,
        now: new Date(NOW + 60_000),
      });

      expect(result).toMatchObject({ valid: true, liveness: { live: true, phase: "active" } });
      const row = await readAuthSession(session.id);
      expect(row?.idleExpiresAt.getTime()).toBe(session.idleExpiresAt.getTime());
      expect(row?.lastActivityAt.getTime()).toBe(session.lastActivityAt.getTime());
    });

    it("stays live in the warning phase through the 30 second grace window", async () => {
      const session = await newSession();

      const warning = await validateAuthSession({
        sessionId: session.id,
        userId,
        sessionVersion: 0,
        pending: false,
        activate: false,
        now: new Date(NOW + IDLE_WARNING_MS),
      });
      expect(warning).toMatchObject({ valid: true, liveness: { live: true, phase: "warning" } });

      const lastMoment = await validateAuthSession({
        sessionId: session.id,
        userId,
        sessionVersion: 0,
        pending: false,
        activate: false,
        now: new Date(NOW + IDLE_WARNING_MS + IDLE_GRACE_MS - 1),
      });
      expect(lastMoment).toMatchObject({ valid: true, liveness: { live: true, phase: "warning" } });
    });

    it("refuses and lazily revokes an idle-expired row at the end of the grace period", async () => {
      const session = await newSession();

      const result = await validateAuthSession({
        sessionId: session.id,
        userId,
        sessionVersion: 0,
        pending: false,
        activate: false,
        now: new Date(NOW + IDLE_WARNING_MS + IDLE_GRACE_MS),
      });

      expect(result).toEqual({ valid: false, reason: "idle_expired" });
      const row = await readAuthSession(session.id);
      expect(row?.revokedAt?.toISOString()).toBe(
        new Date(NOW + IDLE_WARNING_MS + IDLE_GRACE_MS).toISOString(),
      );
      expect(row?.revokedReason).toBe("idle_timeout");
    });

    it("refuses and revokes a session whose account version moved on", async () => {
      const session = await newSession();

      const result = await validateAuthSession({
        sessionId: session.id,
        userId,
        sessionVersion: 1,
        pending: false,
        activate: false,
        now: new Date(NOW + 1000),
      });

      expect(result).toEqual({ valid: false, reason: "session_version" });
      const row = await readAuthSession(session.id);
      expect(row?.revokedReason).toBe("session_version");
    });

    it("refuses a revoked row, an unknown row and another account's row", async () => {
      const session = await newSession();
      await revokeCurrentAuthSession({ sessionId: session.id, userId, reason: "sign_out" });

      await expect(
        validateAuthSession({
          sessionId: session.id,
          userId,
          sessionVersion: 0,
          pending: false,
          activate: false,
          now: new Date(NOW + 1000),
        }),
      ).resolves.toEqual({ valid: false, reason: "revoked" });

      await expect(
        validateAuthSession({
          sessionId: randomUUID(),
          userId,
          sessionVersion: 0,
          pending: false,
          activate: false,
          now: new Date(NOW + 1000),
        }),
      ).resolves.toEqual({ valid: false, reason: "revoked" });

      const other = await createAuthSession({
        userId: otherUserId,
        sessionVersion: 0,
        now: new Date(NOW),
      });
      await expect(
        validateAuthSession({
          sessionId: other.id,
          userId,
          sessionVersion: 0,
          pending: false,
          activate: false,
          now: new Date(NOW + 1000),
        }),
      ).resolves.toEqual({ valid: false, reason: "revoked" });
    });

    it("refuses and revokes at the absolute ceiling even when idle is fresh", async () => {
      const session = await newSession();

      const result = await validateAuthSession({
        sessionId: session.id,
        userId,
        sessionVersion: 0,
        pending: false,
        activate: false,
        now: new Date(NOW + SESSION_ABSOLUTE_MS),
      });

      expect(result).toEqual({ valid: false, reason: "absolute_expired" });
      const row = await readAuthSession(session.id);
      expect(row?.revokedReason).toBe("absolute_expired");
    });

    it("does not let the idle deadline kill a pending social sign-in, but activation renews it", async () => {
      const session = await newSession();

      const pendingForAWhile = await validateAuthSession({
        sessionId: session.id,
        userId,
        sessionVersion: 0,
        pending: true,
        activate: false,
        now: new Date(NOW + IDLE_WARNING_MS + IDLE_GRACE_MS + 60_000),
      });
      expect(pendingForAWhile).toMatchObject({
        valid: true,
        liveness: { live: true, phase: "active" },
      });
      const stillOriginal = await readAuthSession(session.id);
      expect(stillOriginal?.idleExpiresAt.getTime()).toBe(session.idleExpiresAt.getTime());

      const activatedAt = NOW + 20 * 60 * 1000;
      const activated = await validateAuthSession({
        sessionId: session.id,
        userId,
        sessionVersion: 0,
        pending: false,
        activate: true,
        now: new Date(activatedAt),
      });
      expect(activated).toMatchObject({ valid: true, liveness: { live: true, phase: "active" } });
      const row = await readAuthSession(session.id);
      expect(row?.idleExpiresAt.getTime()).toBe(activatedAt + IDLE_WARNING_MS);
      expect(row?.absoluteExpiresAt.getTime()).toBe(session.absoluteExpiresAt.getTime());
      expect(row?.lastActivityAt.getTime()).toBe(activatedAt);
    });
  });

  describe("renewing", () => {
    it("moves only lastActivityAt and idleExpiresAt for a live session", async () => {
      const session = await newSession();
      const renewedAt = NOW + 4 * 60 * 1000;

      const result = await renewAuthSession({
        sessionId: session.id,
        userId,
        now: new Date(renewedAt),
      });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.session.lastActivityAt.getTime()).toBe(renewedAt);
      expect(result.session.idleExpiresAt.getTime()).toBe(renewedAt + IDLE_WARNING_MS);
      expect(result.session.absoluteExpiresAt.getTime()).toBe(session.absoluteExpiresAt.getTime());
      expect(result.liveness).toEqual({ live: true, phase: "active" });
    });

    it("allows renewal from the warning phase within the grace window", async () => {
      const session = await newSession();
      const renewedAt = NOW + IDLE_WARNING_MS + IDLE_GRACE_MS - 1;

      const result = await renewAuthSession({
        sessionId: session.id,
        userId,
        now: new Date(renewedAt),
      });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.session.idleExpiresAt.getTime()).toBe(renewedAt + IDLE_WARNING_MS);
    });

    it("refuses and revokes once the grace window has elapsed", async () => {
      const session = await newSession();
      const at = NOW + IDLE_WARNING_MS + IDLE_GRACE_MS;

      const result = await renewAuthSession({ sessionId: session.id, userId, now: new Date(at) });

      expect(result).toEqual({ ok: false, reason: "idle_expired" });
      const row = await readAuthSession(session.id);
      expect(row?.revokedReason).toBe("idle_timeout");
      expect(row?.idleExpiresAt.getTime()).toBe(session.idleExpiresAt.getTime());
    });

    it("refuses a revoked row, a stale session version, an inactive account and a missing row", async () => {
      const signOutRow = await newSession();
      await revokeCurrentAuthSession({ sessionId: signOutRow.id, userId, reason: "sign_out" });
      await expect(
        renewAuthSession({ sessionId: signOutRow.id, userId, now: new Date(NOW + 1000) }),
      ).resolves.toEqual({ ok: false, reason: "revoked" });

      const versionRow = await newSession();
      await database.user.update({ where: { id: userId }, data: { sessionVersion: 5 } });
      await expect(
        renewAuthSession({ sessionId: versionRow.id, userId, now: new Date(NOW + 1000) }),
      ).resolves.toEqual({ ok: false, reason: "session_version" });
      expect((await readAuthSession(versionRow.id))?.revokedReason).toBe("session_version");
      await database.user.update({ where: { id: userId }, data: { sessionVersion: 0 } });

      const otherRow = await createAuthSession({
        userId: otherUserId,
        sessionVersion: 0,
        now: new Date(NOW),
      });
      await expect(
        renewAuthSession({ sessionId: otherRow.id, userId, now: new Date(NOW + 1000) }),
      ).resolves.toEqual({ ok: false, reason: "unauthenticated" });

      await expect(
        renewAuthSession({ sessionId: randomUUID(), userId, now: new Date(NOW + 1000) }),
      ).resolves.toEqual({ ok: false, reason: "unauthenticated" });

      const inactiveRow = await newSession();
      await database.user.update({ where: { id: userId }, data: { status: "SUSPENDED" } });
      await expect(
        renewAuthSession({ sessionId: inactiveRow.id, userId, now: new Date(NOW + 1000) }),
      ).resolves.toEqual({ ok: false, reason: "unauthenticated" });
      await database.user.update({ where: { id: userId }, data: { status: "ACTIVE" } });
    });
  });

  describe("revoking", () => {
    it("revokes only the current session and keeps other devices signed in", async () => {
      const current = await newSession();
      const otherDevice = await newSession(NOW + 1000);

      await revokeCurrentAuthSession({
        sessionId: current.id,
        userId,
        reason: "sign_out",
      });

      expect((await readAuthSession(current.id))?.revokedReason).toBe("sign_out");
      expect((await readAuthSession(otherDevice.id))?.revokedAt).toBeNull();
    });

    it("does not let one account revoke another account's session id", async () => {
      const foreign = await createAuthSession({
        userId: otherUserId,
        sessionVersion: 0,
        now: new Date(NOW),
      });

      await revokeCurrentAuthSession({ sessionId: foreign.id, userId, reason: "sign_out" });

      expect((await readAuthSession(foreign.id))?.revokedAt).toBeNull();
    });

    it("revokes every session and bumps the account version for sign-out everywhere", async () => {
      const first = await newSession();
      const second = await newSession(NOW + 1000);
      const foreign = await createAuthSession({
        userId: otherUserId,
        sessionVersion: 0,
        now: new Date(NOW),
      });

      const result = await revokeAllAuthSessionsForUser({ userId, reason: "sign_out_all" });

      expect(result).toEqual({ ok: true, revoked: 2 });
      expect((await readAuthSession(first.id))?.revokedReason).toBe("sign_out_all");
      expect((await readAuthSession(second.id))?.revokedReason).toBe("sign_out_all");
      const user = await database.user.findUniqueOrThrow({
        where: { id: userId },
        select: { sessionVersion: true },
      });
      expect(user.sessionVersion).toBe(1);
      expect((await readAuthSession(foreign.id))?.revokedAt).toBeNull();
    });

    it("revokes all sessions without bumping the version on a password change", async () => {
      const first = await newSession();
      const second = await newSession(NOW + 1000);

      await revokeSessionsForUserOnPasswordChange(userId);

      expect((await readAuthSession(first.id))?.revokedReason).toBe("password_changed");
      expect((await readAuthSession(second.id))?.revokedReason).toBe("password_changed");
      const user = await database.user.findUniqueOrThrow({
        where: { id: userId },
        select: { sessionVersion: true },
      });
      expect(user.sessionVersion).toBe(0);
    });
  });
});
