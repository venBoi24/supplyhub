// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- Fake Prisma facade for social linking tests; no database is contacted. */

import { beforeEach, describe, expect, it, vi } from "vitest";

import { Prisma } from "@/generated/prisma/client";

const state = vi.hoisted(() => ({ db: {} as any }));

vi.mock("@/server/db/client", () => ({ getDatabase: () => state.db }));
vi.mock("@/lib/logging/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import {
  completeSocialLink,
  fallbackNameFromEmail,
  normalizeGoogleProfile,
  resolveSocialSignIn,
} from "@/server/auth/oauth-accounts";

interface OAuthRow {
  userId: string;
  provider: string;
  providerAccountId: string;
  email: string;
  emailVerified: boolean;
}

let links: OAuthRow[];
let users: Array<{ id: string; email: string; name: string; [key: string]: unknown }>;
let userSequence = 0;

function makeDb() {
  const db: any = {
    oAuthAccount: {
      findUnique: async (args: any) => {
        const key = args.where.provider_providerAccountId;
        return (
          links.find(
            (row) => row.provider === key.provider && row.providerAccountId === key.providerAccountId,
          ) ?? null
        );
      },
      create: async (args: any) => {
        links.push(args.data);
        return args.data;
      },
    },
    user: {
      findUnique: async (args: any) =>
        users.find((row) => row.email === args.where.email) ?? null,
      create: async (args: any) => {
        const row = { id: `user-${++userSequence}`, ...args.data };
        users.push(row);
        return row;
      },
    },
    $transaction: async (callback: any) => callback(db),
  };

  return db;
}

beforeEach(() => {
  links = [];
  users = [];
  userSequence = 0;
  state.db = makeDb();
});

describe("normalizeGoogleProfile", () => {
  it("refuses a profile with no address", () => {
    expect(
      normalizeGoogleProfile({ providerAccountId: "g1", email: "  ", emailVerified: true }),
    ).toEqual({ ok: false, error: "no_email" });
  });

  it.each([[false], [undefined], [null]])(
    "refuses an unverified address (%#)",
    (emailVerified) => {
      expect(
        normalizeGoogleProfile({
          providerAccountId: "g1",
          email: "Seller@Example.com",
          emailVerified: emailVerified as boolean | null | undefined,
        }),
      ).toEqual({ ok: false, error: "email_not_verified" });
    },
  );

  it("normalises the address and falls back to the local part for a name", () => {
    const result = normalizeGoogleProfile({
      providerAccountId: "g1",
      email: "  Seller@Example.com ",
      emailVerified: true,
      name: "   Ada   Odinga  ",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.profile.email).toBe("seller@example.com");
    expect(result.profile.name).toBe("Ada Odinga");

    const unnamed = normalizeGoogleProfile({
      providerAccountId: "g1",
      email: "ventureboy82@gmail.com",
      emailVerified: true,
      name: "",
    });
    expect(unnamed.ok && unnamed.profile.name).toBe("ventureboy82");
    expect(fallbackNameFromEmail("a@b.co")).toBe("a");
    expect(fallbackNameFromEmail("@b.co")).toBe("member");
    expect(fallbackNameFromEmail(`${"x".repeat(120)}@b.co`)).toHaveLength(80);
  });
});

describe("resolveSocialSignIn", () => {
  const profile = {
    provider: "google",
    providerAccountId: "g-1",
    email: "maker@example.com",
    emailVerified: true,
    name: "Amina Mwinyi",
  };

  it("uses an existing provider link", async () => {
    links.push({
      userId: "user-77",
      provider: "google",
      providerAccountId: "g-1",
      email: profile.email,
      emailVerified: true,
    });

    const result = await resolveSocialSignIn(profile, null);

    expect(result).toEqual({
      userId: "user-77",
      email: profile.email,
      name: profile.name,
      needsLink: false,
      created: false,
    });
    expect(users).toHaveLength(0);
  });

  it("matches a password account by email but withholds the link until the code passes", async () => {
    users.push({ id: "user-3", email: profile.email, name: "Existing Maker" });

    const result = await resolveSocialSignIn(profile, "SELLER");

    expect(result).toEqual({
      userId: "user-3",
      email: profile.email,
      name: "Existing Maker",
      needsLink: true,
      created: false,
    });
    expect(links).toHaveLength(0);
  });

  it("creates a customer, never the role from the sign-up hint", async () => {
    const result = await resolveSocialSignIn(profile, "COURIER");

    expect(result.created).toBe(true);
    expect(result.needsLink).toBe(false);
    expect(users).toHaveLength(1);
    expect(users[0]).toMatchObject({
      email: profile.email,
      name: profile.name,
      passwordHash: null,
      role: "CUSTOMER",
      status: "ACTIVE",
    });
    expect(users[0]!.emailVerifiedAt).toBeInstanceOf(Date);
    expect(links).toEqual([
      {
        userId: users[0]!.id,
        provider: "google",
        providerAccountId: "g-1",
        email: profile.email,
        emailVerified: true,
      },
    ]);
  });

  it("re-resolves onto the winning row after a unique-constraint race", async () => {
    const db = state.db as any;
    const duplicate = Object.create(Prisma.PrismaClientKnownRequestError.prototype) as Error & {
      code?: string;
    };
    duplicate.code = "P2002";

    db.$transaction = async () => {
      throw duplicate;
    };
    db.user.findUnique = async (args: any) =>
      args.where.email === profile.email ? { id: "user-race", name: "Racer" } : null;

    const result = await resolveSocialSignIn(profile, null);

    expect(result).toEqual({
      userId: "user-race",
      email: profile.email,
      name: "Racer",
      needsLink: true,
      created: false,
    });
    expect(links).toHaveLength(0);
  });
});

describe("completeSocialLink", () => {
  it("writes the link once the code has passed", async () => {
    await completeSocialLink({
      userId: "user-3",
      provider: "google",
      providerAccountId: "g-1",
      email: "maker@example.com",
    });

    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ userId: "user-3", providerAccountId: "g-1" });
  });

  it("never re-points a provider identity that already belongs to another account", async () => {
    links.push({
      userId: "user-owner",
      provider: "google",
      providerAccountId: "g-1",
      email: "owner@example.com",
      emailVerified: true,
    });

    await completeSocialLink({
      userId: "user-thief",
      provider: "google",
      providerAccountId: "g-1",
      email: "thief@example.com",
    });

    expect(links).toHaveLength(1);
    expect(links[0]!.userId).toBe("user-owner");
  });

  it("is idempotent for the same account", async () => {
    await completeSocialLink({
      userId: "user-3",
      provider: "google",
      providerAccountId: "g-1",
      email: "maker@example.com",
    });
    await completeSocialLink({
      userId: "user-3",
      provider: "google",
      providerAccountId: "g-1",
      email: "maker@example.com",
    });

    expect(links).toHaveLength(1);
  });
});
