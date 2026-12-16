// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- Fake Prisma facade; no database is contacted. */

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ db: {} as any }));
const storageState = vi.hoisted(() => ({ puts: [] as any[], deletes: [] as string[] }));

vi.mock("@/server/db/client", () => ({ getDatabase: () => state.db }));
vi.mock("@/server/storage/object-storage", () => ({
  getStorage: () => ({
    put: async (key: string, bytes: Uint8Array, contentType: string) => {
      storageState.puts.push({ key, bytes, contentType });
    },
    delete: async (key: string) => {
      storageState.deletes.push(key);
    },
  }),
}));

import {
  activateDriverAccount,
  cancelManagedDriverAccount,
  confirmDriverIdentityDetails,
  createManagedDriverAccount,
  findDriverActivation,
  removeManagedCourierAssociation,
  resendDriverActivation,
  setManagedCourierStatus,
  updateManagedDriverDetails,
  type ManagedDriverDetails,
  type ManagedDriverUploadFile,
} from "@/server/delivery/seller-couriers";
import { issueAccountToken } from "@/server/auth/account-tokens";

/**
 * The seller-managed delivery person lifecycle end to end at the function boundary: the
 * seller creates the real account, the driver's activation is the consent that binds it,
 * the seller decides on it, and removal detaches it. The security rules pinned here are
 * the ones a crafted request must not be able to break — a seller can never reach an
 * independent courier or another seller's driver, the seller never sets a password, the
 * activation is single-use and the association is stamped only by the driver's consent,
 * and removal detaches without destroying anything.
 */

let fake: {
  vendor: any;
  user: any;
  profile: any;
  link: any;
  createdUser: any;
  createdLink: any;
  createdProfile: any;
  createdApplication: any;
  createdDocuments: any[];
  application: any;
  documents: any[];
  shipments: Array<{
    status: string;
    assignments: Array<{ courierId: string; isActive: boolean }>;
  }>;
  claimCount: number;
  failUserCreate: boolean;
  tokens: any[];
  profileUpdates: any[];
  applicationUpdates: any[];
  linkUpdateMany: any[];
  documentUpdates: any[];
  userUpdates: any[];
  audits: any[];
  notifications: any[];
};

function rollbackSnapshot() {
  return structuredClone({
    createdUser: fake.createdUser,
    createdLink: fake.createdLink,
    createdProfile: fake.createdProfile,
    createdApplication: fake.createdApplication,
    createdDocuments: fake.createdDocuments,
    tokens: fake.tokens,
    profileUpdates: fake.profileUpdates,
    applicationUpdates: fake.applicationUpdates,
    linkUpdateMany: fake.linkUpdateMany,
    documentUpdates: fake.documentUpdates,
    userUpdates: fake.userUpdates,
    audits: fake.audits,
  });
}

/** The single link fixture, filtered the way each nested select asked for it. */
function nestedLinks(where: any): any[] {
  if (!where || !fake.link) return [];
  if (where.status && fake.link.status !== where.status) return [];
  if (where.vendorId && fake.link.vendorId !== where.vendorId) return [];
  return [fake.link];
}

function makeDb() {
  const db: any = {
    vendor: {
      findUnique: async () => fake.vendor,
    },
    user: {
      findUnique: async (args: any) => {
        if (!fake.user) return null;
        return {
          ...fake.user,
          courierProfile:
            args?.select?.courierProfile && fake.profile
              ? {
                  id: fake.profile.id,
                  vendorId: fake.profile.vendorId,
                  registrationSource: fake.profile.registrationSource,
                  vendorLinks: nestedLinks(args.select.courierProfile.select?.vendorLinks?.where),
                }
              : null,
        };
      },
      create: async (args: any) => {
        fake.createdUser = args.data;
        if (fake.failUserCreate) throw new Error("commit failed");
        return { id: "user-new", ...args.data };
      },
      update: async (args: any) => {
        fake.userUpdates.push(args);
        return fake.user;
      },
    },
    courierProfile: {
      findUnique: async (args: any) => {
        if (!fake.profile) return null;
        if (args?.where?.userId && fake.profile.userId !== args.where.userId) return null;
        if (args?.where?.id && fake.profile.id !== args.where.id) return null;
        return {
          ...fake.profile,
          user: fake.user ? { id: fake.user.id, email: fake.user.email } : undefined,
          vendorLinks: nestedLinks(args?.select?.vendorLinks?.where),
        };
      },
      create: async (args: any) => {
        fake.createdProfile = args.data;
        return { id: "courier-new", ...args.data };
      },
      update: async (args: any) => {
        fake.profileUpdates.push(args);
        return fake.profile;
      },
    },
    courierApplication: {
      findFirst: async () => fake.application,
      create: async (args: any) => {
        fake.createdApplication = args.data;
        return { ...args.data };
      },
      update: async (args: any) => {
        fake.applicationUpdates.push(args);
        return fake.application;
      },
    },
    courierVendorLink: {
      findFirst: async (args: any) => {
        const where = args?.where ?? {};
        if (!fake.link) return null;
        if (where.vendorId && fake.link.vendorId !== where.vendorId) return null;
        if (where.courierId && fake.link.courierId !== where.courierId) return null;
        if (where.status?.in && !where.status.in.includes(fake.link.status)) return null;
        return fake.link;
      },
      create: async (args: any) => {
        fake.createdLink = args.data;
        return { id: "link-new", ...args.data };
      },
      updateMany: async (args: any) => {
        fake.linkUpdateMany.push(args);
        return { count: fake.claimCount };
      },
    },
    courierDocument: {
      findMany: async () => fake.documents,
      createMany: async (args: any) => {
        fake.createdDocuments.push(...args.data);
        return { count: args.data.length };
      },
      update: async (args: any) => {
        fake.documentUpdates.push(args);
        return args;
      },
    },
    accountToken: {
      deleteMany: async (args: any) => {
        const before = fake.tokens.length;
        fake.tokens = fake.tokens.filter(
          (token: any) =>
            !(
              token.userId === args.where.userId &&
              token.purpose === args.where.purpose &&
              token.usedAt === null
            ),
        );
        return { count: before - fake.tokens.length };
      },
      create: async (args: any) => {
        const row = { id: `token-${fake.tokens.length + 1}`, usedAt: null, ...args.data };
        fake.tokens.push(row);
        return row;
      },
      findUnique: async (args: any) => {
        const row = fake.tokens.find((token: any) => token.tokenHash === args?.where?.tokenHash);
        if (!row) return null;
        return {
          ...row,
          user: {
            email: fake.user?.email ?? "",
            name: fake.user?.name ?? "",
            courierProfile: fake.profile
              ? {
                  legalName: fake.profile.legalName,
                  vendorLinks: nestedLinks({ status: "PENDING_ACTIVATION" }).map((link: any) => ({
                    vendor: {
                      name: link.vendor?.name ?? "",
                      companyName: link.vendor?.companyName ?? "",
                    },
                  })),
                }
              : null,
          },
        };
      },
      updateMany: async (args: any) => {
        const row = fake.tokens.find(
          (token: any) => token.id === args.where.id && token.usedAt === null,
        );
        if (!row) return { count: 0 };
        row.usedAt = args.data.usedAt;
        return { count: 1 };
      },
    },
    shipment: {
      count: async (args: any) => {
        const where = args?.where;
        const matchesClause = (shipment: (typeof fake.shipments)[number], clause: any) => {
          if (clause?.status?.in && !clause.status.in.includes(shipment.status)) return false;
          if (clause?.assignments?.some) {
            const wanted = clause.assignments.some;
            return shipment.assignments.some(
              (assignment) =>
                (!wanted.courierId || assignment.courierId === wanted.courierId) &&
                (wanted.isActive === undefined || assignment.isActive === wanted.isActive),
            );
          }
          return true;
        };
        if (Array.isArray(where?.OR)) {
          return fake.shipments.filter((shipment) =>
            where.OR.some((clause: any) => matchesClause(shipment, clause)),
          ).length;
        }
        return fake.shipments.filter((shipment) => matchesClause(shipment, where ?? {})).length;
      },
    },
    auditLog: {
      create: async (args: any) => fake.audits.push(args.data),
    },
    notification: {
      createMany: async (args: any) => {
        for (const row of args.data) fake.notifications.push(row);
        return { count: args.data.length };
      },
      create: async (args: any) => {
        fake.notifications.push(args.data);
        return args.data;
      },
    },
    $transaction: async (callback: any) => {
      // A real transaction rolls back on throw; the fake restores its recorded writes so
      // the single-use claim race can be observed as "the loser left nothing behind".
      const snapshot = rollbackSnapshot();
      try {
        return await callback(db);
      } catch (error) {
        Object.assign(fake, snapshot);
        throw error;
      }
    },
  };
  return db;
}

beforeEach(() => {
  fake = {
    vendor: { id: "vendor-1", status: "APPROVED" },
    user: {
      id: "user-driver",
      email: "driver@supplyhub.local",
      name: "Synthetic Test Courier",
      role: "CUSTOMER",
    },
    profile: null,
    link: null,
    createdUser: null,
    createdLink: null,
    createdProfile: null,
    createdApplication: null,
    createdDocuments: [],
    application: null,
    documents: [],
    shipments: [],
    claimCount: 1,
    failUserCreate: false,
    tokens: [],
    profileUpdates: [],
    applicationUpdates: [],
    linkUpdateMany: [],
    documentUpdates: [],
    userUpdates: [],
    audits: [],
    notifications: [],
  };
  state.db = makeDb();
  storageState.puts = [];
  storageState.deletes = [];
});

function pendingLink(overrides: Record<string, unknown> = {}) {
  return {
    id: "link-1",
    vendorId: "vendor-1",
    courierId: "courier-1",
    email: "driver@supplyhub.local",
    status: "PENDING_ACTIVATION",
    vendor: { name: "UBUYU SHOP", companyName: "UBUYU Shop Ltd", ownerId: "user-seller" },
    ...overrides,
  };
}

function managedProfile(overrides: Record<string, unknown> = {}) {
  return {
    id: "courier-1",
    userId: "user-driver",
    vendorId: "vendor-1",
    registrationSource: "SELLER_MANAGED",
    legalName: "Synthetic Test Courier",
    ...overrides,
  };
}

const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6]);
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]);

const selfieFile: ManagedDriverUploadFile = {
  type: "SELFIE",
  filename: "selfie.jpg",
  bytes: JPEG_BYTES,
  contentType: "image/jpeg",
};
const nationalIdFile: ManagedDriverUploadFile = {
  type: "NATIONAL_ID",
  filename: "nida.png",
  bytes: PNG_BYTES,
  contentType: "image/png",
};

const managedFiles: ManagedDriverUploadFile[] = [selfieFile, nationalIdFile];

const managedDetails: ManagedDriverDetails & { files: readonly ManagedDriverUploadFile[] } = {
  email: "Driver@SupplyHub.local",
  name: "Synthetic Test Courier",
  phone: "+255714000123",
  legalName: "Synthetic Test Courier",
  nationalIdNumber: "19900101-1234567-89012",
  region: "Dar es Salaam",
  district: "Ilala",
  dateOfBirth: new Date("1990-01-01"),
  files: managedFiles,
};

describe("seller account creation", () => {
  it("creates a real account, identity pack and pending link — and never a password", async () => {
    fake.user = null; // nobody holds this address yet
    const result = await createManagedDriverAccount("vendor-1", "user-seller", managedDetails);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.email).toBe("driver@supplyhub.local");
    expect(result.userId).toBe("user-new");
    expect(result.courierId).toBe("courier-new");
    expect(result.token).toMatch(/^[A-Za-z0-9_-]{43}$/);

    // The seller supplies identity, never credentials: the account is born passwordless
    // and the driver's own password arrives only at activation.
    expect(fake.createdUser).toMatchObject({
      name: "Synthetic Test Courier",
      email: "driver@supplyhub.local",
      phone: "+255714000123",
      passwordHash: null,
    });

    // Consent comes before association: the profile carries no vendor pointer until
    // the driver opens the activation link.
    expect(fake.createdProfile).toMatchObject({
      userId: "user-new",
      vendorId: null,
      registrationSource: "SELLER_MANAGED",
      status: "PENDING",
      availability: "OFFLINE",
      legalName: "Synthetic Test Courier",
      nationalIdNumber: "19900101-1234567-89012",
    });
    expect(fake.createdApplication).toMatchObject({
      status: "PENDING_REVIEW",
      resubmissionCount: 0,
    });
    expect(fake.createdLink).toMatchObject({
      vendorId: "vendor-1",
      status: "PENDING_ACTIVATION",
      createdById: "user-seller",
    });
    expect(fake.createdLink).not.toHaveProperty("email");

    // The identity pack lands as private rows, one per mandated slot.
    expect(fake.createdDocuments).toHaveLength(2);
    expect(fake.createdDocuments.map((document) => document.type).sort()).toEqual([
      "NATIONAL_ID",
      "SELFIE",
    ]);
    for (const document of fake.createdDocuments) {
      expect(document.status).toBe("PENDING");
      expect(document.storageKey).toMatch(/^courier-documents\/[0-9a-f-]+\/[0-9a-f-]+\.(jpg|png)$/);
      expect(document.contentHash).toMatch(/^[a-f0-9]{64}$/);
      expect(document.byteSize).toBeGreaterThan(0);
    }
    expect(storageState.puts).toHaveLength(2);
    expect(storageState.deletes).toHaveLength(0);

    expect(fake.audits).toHaveLength(1);
    expect(fake.audits[0]).toMatchObject({
      action: "COURIER_ACCOUNT_CREATED",
      actorId: "user-seller",
      metadata: { vendorId: "vendor-1", registrationSource: "SELLER_MANAGED", path: "create" },
    });

    // The activation secret exists only as a hash, expiring in three days.
    expect(fake.tokens).toHaveLength(1);
    const stored = fake.tokens[0];
    expect(stored.purpose).toBe("DRIVER_ACTIVATION");
    expect(stored.usedAt).toBeNull();
    expect(stored.tokenHash).not.toContain(result.token);
    expect(stored.tokenHash).toMatch(/^[a-f0-9]{64}$/);
    const hours = (stored.expiresAt.getTime() - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(71);
    expect(hours).toBeLessThanOrEqual(72);
  });

  it("is transactional: a failed commit leaves no account, no rows, no live token", async () => {
    fake.user = null;
    fake.failUserCreate = true;
    await expect(
      createManagedDriverAccount("vendor-1", "user-seller", managedDetails),
    ).rejects.toThrow("commit failed");

    expect(fake.createdUser).toBeNull();
    expect(fake.createdProfile).toBeNull();
    expect(fake.createdApplication).toBeNull();
    expect(fake.createdLink).toBeNull();
    expect(fake.audits).toHaveLength(0);
    expect(fake.tokens).toHaveLength(0);
    // The stored bytes go with the failed transaction — nothing is orphaned.
    expect(storageState.puts).toHaveLength(2);
    expect(storageState.deletes).toHaveLength(2);
  });

  it("refuses an unapproved vendor before anything is written", async () => {
    fake.vendor = { id: "vendor-1", status: "PENDING" };
    expect(await createManagedDriverAccount("vendor-1", "user-seller", managedDetails)).toEqual({
      ok: false,
      error: "vendor_not_approved",
    });
    expect(fake.createdUser).toBeNull();
    expect(fake.createdLink).toBeNull();
    expect(fake.tokens).toHaveLength(0);
    expect(storageState.puts).toHaveLength(0);
  });

  it("refuses to claim an independent courier or another seller's driver", async () => {
    fake.profile = managedProfile({ vendorId: null, registrationSource: "INDEPENDENT" });
    expect(await createManagedDriverAccount("vendor-1", "user-seller", managedDetails)).toEqual({
      ok: false,
      error: "courier_is_independent",
    });

    fake.profile = managedProfile({ vendorId: "vendor-2" });
    expect(await createManagedDriverAccount("vendor-1", "user-seller", managedDetails)).toEqual({
      ok: false,
      error: "courier_owned_by_another_seller",
    });

    fake.profile = managedProfile();
    expect(await createManagedDriverAccount("vendor-1", "user-seller", managedDetails)).toEqual({
      ok: false,
      error: "already_exists",
    });

    // A live pending claim is just as un-duplicable as an activated association.
    fake.profile = managedProfile({ vendorId: null });
    fake.link = pendingLink();
    expect(await createManagedDriverAccount("vendor-1", "user-seller", managedDetails)).toEqual({
      ok: false,
      error: "already_exists",
    });

    expect(fake.createdLink).toBeNull();
    expect(fake.createdUser).toBeNull();
  });

  it("refuses a detached courier no history ties to this seller", async () => {
    fake.profile = managedProfile({ vendorId: null });
    fake.link = pendingLink({ vendorId: "vendor-2", status: "REMOVED" });
    expect(await createManagedDriverAccount("vendor-1", "user-seller", managedDetails)).toEqual({
      ok: false,
      error: "cannot_claim_user",
    });
    expect(fake.createdLink).toBeNull();
  });

  it("demands exactly the selfie and the NIDA document", async () => {
    fake.user = null;
    expect(
      await createManagedDriverAccount("vendor-1", "user-seller", {
        ...managedDetails,
        files: [selfieFile],
      }),
    ).toEqual({ ok: false, error: "identity_slots_required" });

    expect(
      await createManagedDriverAccount("vendor-1", "user-seller", {
        ...managedDetails,
        files: [
          ...managedFiles,
          {
            type: "DRIVING_LICENCE",
            filename: "licence.jpg",
            bytes: JPEG_BYTES,
            contentType: "image/jpeg",
          },
        ],
      }),
    ).toEqual({ ok: false, error: "identity_slots_required" });

    // A file whose bytes do not match its content type is refused before any write.
    expect(
      await createManagedDriverAccount("vendor-1", "user-seller", {
        ...managedDetails,
        files: [
          { type: "SELFIE", filename: "selfie.jpg", bytes: PNG_BYTES, contentType: "image/jpeg" },
          nationalIdFile,
        ],
      }),
    ).toEqual({ ok: false, error: "invalid_file_signature" });

    expect(fake.createdUser).toBeNull();
    expect(storageState.puts).toHaveLength(0);
  });

  it("associates an existing user without ever creating a second account", async () => {
    fake.user = {
      id: "user-driver",
      email: "driver@supplyhub.local",
      name: "Synthetic Test Courier",
    };
    fake.profile = null;
    const result = await createManagedDriverAccount("vendor-1", "user-seller", managedDetails);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.userId).toBe("user-driver");
    expect(fake.createdUser).toBeNull();
    expect(fake.createdProfile).toMatchObject({ userId: "user-driver", vendorId: null });
  });

  it("may re-create a detached driver whose provenance was kept, refreshing the identity", async () => {
    fake.profile = managedProfile({ vendorId: null, legalName: "Old Name" });
    fake.link = pendingLink({ status: "REMOVED" });
    const result = await createManagedDriverAccount("vendor-1", "user-seller", managedDetails);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // No new user and no new profile: the existing row follows the new identity pack
    // and the driver confirms it after sign-in. Provenance is never rewritten.
    expect(fake.createdUser).toBeNull();
    expect(fake.createdProfile).toBeNull();
    expect(fake.profileUpdates[0]).toMatchObject({
      where: { id: "courier-1" },
      data: {
        legalName: "Synthetic Test Courier",
        nationalIdNumber: "19900101-1234567-89012",
        identityConfirmedAt: null,
      },
    });
    expect(fake.createdLink).toMatchObject({ status: "PENDING_ACTIVATION" });
    expect(fake.audits[0].metadata).toMatchObject({ path: "relink" });
  });
});

describe("driver activation", () => {
  it("binds the association only when the driver sets their own password and consents", async () => {
    fake.profile = managedProfile({ vendorId: null });
    fake.link = pendingLink();
    const token = await issueAccountToken("user-driver", "DRIVER_ACTIVATION");

    const result = await activateDriverAccount(token, { passwordHash: "argon2-driver-secret" });
    expect(result).toEqual({
      ok: true,
      userId: "user-driver",
      courierId: "courier-1",
      vendorId: "vendor-1",
    });

    // The password written here is the driver's own; the session opened before
    // activation is invalidated with the sign-in.
    expect(fake.userUpdates[0]).toMatchObject({
      where: { id: "user-driver" },
      data: {
        passwordHash: "argon2-driver-secret",
        role: "COURIER",
        status: "ACTIVE",
        emailVerifiedAt: expect.any(Date),
        sessionVersion: { increment: 1 },
      },
    });

    // Consent stamps the ownership pointer — the one and only place it is written.
    expect(fake.profileUpdates[0]).toEqual({
      where: { id: "courier-1" },
      data: { vendorId: "vendor-1" },
    });
    expect(fake.linkUpdateMany[0]).toMatchObject({
      where: { id: "link-1", status: "PENDING_ACTIVATION" },
      data: { status: "ACTIVE", acceptedById: "user-driver", acceptedAt: expect.any(Date) },
    });

    expect(fake.audits[0]).toMatchObject({
      action: "COURIER_ACCOUNT_ACTIVATED",
      actorId: "user-driver",
      metadata: { vendorId: "vendor-1", registrationSource: "SELLER_MANAGED" },
    });
    expect(fake.notifications[0]).toMatchObject({
      userId: "user-seller",
      titleKey: "delivery.notifications.managedCourierAccountActivated.title",
    });

    // The token is spent exactly once.
    const view = await findDriverActivation(token);
    expect(view?.state).toBe("used");
  });

  it("rolls the loser of a double submit back to nothing", async () => {
    fake.profile = managedProfile({ vendorId: null });
    fake.link = pendingLink();
    const token = await issueAccountToken("user-driver", "DRIVER_ACTIVATION");
    fake.claimCount = 0; // the other submit won the claim

    expect(await activateDriverAccount(token, { passwordHash: "argon2-driver-secret" })).toEqual({
      ok: false,
      error: "activation_invalid",
    });
    // The rollback fake restores the transaction's writes: no half-bound driver.
    expect(fake.userUpdates).toHaveLength(0);
    expect(fake.profileUpdates).toHaveLength(0);
    expect(fake.audits).toHaveLength(0);
    expect(fake.notifications).toHaveLength(0);
  });

  it("treats a spent token as dead", async () => {
    fake.profile = managedProfile({ vendorId: null });
    fake.link = pendingLink();
    const token = await issueAccountToken("user-driver", "DRIVER_ACTIVATION");

    expect(await activateDriverAccount(token, { passwordHash: "argon2-a" })).toMatchObject({
      ok: true,
    });
    expect(await activateDriverAccount(token, { passwordHash: "argon2-b" })).toEqual({
      ok: false,
      error: "activation_invalid",
    });
    // The second attempt changed nothing.
    expect(fake.userUpdates).toHaveLength(1);
    expect(fake.profileUpdates).toHaveLength(1);
  });

  it("refuses unknown, expired, and wrong-purpose tokens", async () => {
    fake.profile = managedProfile({ vendorId: null });
    fake.link = pendingLink();

    expect(await activateDriverAccount("not-a-real-token", { passwordHash: "x" })).toEqual({
      ok: false,
      error: "activation_invalid",
    });

    const expired = await issueAccountToken("user-driver", "DRIVER_ACTIVATION");
    fake.tokens[0].expiresAt = new Date(Date.now() - 1000);
    expect(await activateDriverAccount(expired, { passwordHash: "x" })).toEqual({
      ok: false,
      error: "activation_invalid",
    });

    const wrongPurpose = await issueAccountToken("user-driver", "PASSWORD_RESET");
    expect(await activateDriverAccount(wrongPurpose, { passwordHash: "x" })).toEqual({
      ok: false,
      error: "activation_invalid",
    });

    expect(fake.userUpdates).toHaveLength(0);
    expect(fake.profileUpdates).toHaveLength(0);
    expect(fake.linkUpdateMany).toHaveLength(0);
  });

  it("binds nothing when there is no pending claim to accept", async () => {
    fake.profile = managedProfile({ vendorId: null });
    fake.link = pendingLink({ status: "CANCELLED" });
    const token = await issueAccountToken("user-driver", "DRIVER_ACTIVATION");

    expect(await activateDriverAccount(token, { passwordHash: "x" })).toEqual({
      ok: false,
      error: "activation_invalid",
    });
    expect(fake.userUpdates).toHaveLength(0);
    expect(fake.profileUpdates).toHaveLength(0);
    expect(fake.linkUpdateMany).toHaveLength(0);
  });
});

describe("the activation page", () => {
  it("reveals only the account and seller the token names", async () => {
    fake.profile = managedProfile({ vendorId: null });
    fake.link = pendingLink();
    const token = await issueAccountToken("user-driver", "DRIVER_ACTIVATION");

    expect(await findDriverActivation(token)).toEqual({
      state: "ready",
      email: "driver@supplyhub.local",
      driverName: "Synthetic Test Courier",
      sellerName: "UBUYU Shop Ltd",
    });
  });

  it("reports spent and expired tokens as such", async () => {
    fake.profile = managedProfile({ vendorId: null });
    fake.link = pendingLink();

    const spent = await issueAccountToken("user-driver", "DRIVER_ACTIVATION");
    fake.tokens[0].usedAt = new Date();
    expect((await findDriverActivation(spent))?.state).toBe("used");

    fake.tokens = [];
    const expired = await issueAccountToken("user-driver", "DRIVER_ACTIVATION");
    fake.tokens[0].expiresAt = new Date(Date.now() - 1000);
    expect((await findDriverActivation(expired))?.state).toBe("expired");
  });

  it("shows nothing for unknown or wrong-purpose tokens", async () => {
    fake.profile = managedProfile({ vendorId: null });
    fake.link = pendingLink();
    expect(await findDriverActivation("not-a-real-token")).toBeNull();

    const wrongPurpose = await issueAccountToken("user-driver", "PASSWORD_RESET");
    expect(await findDriverActivation(wrongPurpose)).toBeNull();
  });
});

describe("activation resend", () => {
  it("mints a fresh single-use token and retires the old one", async () => {
    fake.profile = managedProfile({ vendorId: null, legalName: "Synthetic Test Courier" });
    fake.link = pendingLink();
    const first = await issueAccountToken("user-driver", "DRIVER_ACTIVATION");

    const result = await resendDriverActivation("vendor-1", "user-seller", "courier-1");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.email).toBe("driver@supplyhub.local");
    expect(result.driverName).toBe("Synthetic Test Courier");
    expect(result.token).not.toBe(first);

    // Issuing the replacement retired the previous unused secret: never two live links.
    expect(fake.tokens).toHaveLength(1);
    expect(fake.tokens[0].tokenHash).not.toContain(first);
    expect(fake.tokens[0].usedAt).toBeNull();
    expect(fake.audits[0]).toMatchObject({
      action: "COURIER_ACTIVATION_RESENT",
      actorId: "user-seller",
    });
  });

  it("a retry after failed mail delivery still leaves exactly one active token", async () => {
    fake.profile = managedProfile({ vendorId: null, legalName: "Synthetic Test Courier" });
    fake.link = pendingLink();

    const first = await resendDriverActivation("vendor-1", "user-seller", "courier-1");
    const second = await resendDriverActivation("vendor-1", "user-seller", "courier-1");
    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(second.token).not.toBe(first.token);
    expect(fake.tokens).toHaveLength(1);
    expect(fake.tokens[0].usedAt).toBeNull();
    expect(fake.audits.filter((row) => row.action === "COURIER_ACTIVATION_RESENT")).toHaveLength(2);
  });

  it("resends only a pending activation this seller owns", async () => {
    expect(await resendDriverActivation("vendor-1", "user-seller", "courier-1")).toEqual({
      ok: false,
      error: "not_found",
    });

    fake.profile = managedProfile({ vendorId: null, registrationSource: "INDEPENDENT" });
    expect(await resendDriverActivation("vendor-1", "user-seller", "courier-1")).toEqual({
      ok: false,
      error: "not_managed",
    });

    fake.profile = managedProfile({ vendorId: "vendor-2" });
    expect(await resendDriverActivation("vendor-1", "user-seller", "courier-1")).toEqual({
      ok: false,
      error: "forbidden",
    });

    fake.profile = managedProfile();
    fake.link = pendingLink({ status: "ACTIVE" });
    expect(await resendDriverActivation("vendor-1", "user-seller", "courier-1")).toEqual({
      ok: false,
      error: "not_pending_activation",
    });

    expect(fake.tokens).toHaveLength(0);
    expect(fake.audits).toHaveLength(0);
  });
});

describe("cancellation", () => {
  it("kills the pending claim and its links, leaving the account rows alone", async () => {
    fake.profile = managedProfile({ vendorId: null });
    fake.link = pendingLink();
    await issueAccountToken("user-driver", "DRIVER_ACTIVATION");

    expect(
      await cancelManagedDriverAccount(
        "vendor-1",
        "user-seller",
        "courier-1",
        "Found another driver",
      ),
    ).toEqual({ ok: true });

    expect(fake.linkUpdateMany[0]).toMatchObject({
      where: { id: "link-1", status: "PENDING_ACTIVATION" },
      data: {
        status: "CANCELLED",
        revokedById: "user-seller",
        removalReason: "Found another driver",
      },
    });
    // The unopened activation dies with the claim, so a link the seller changed their
    // mind about is never redeemable.
    expect(fake.tokens).toHaveLength(0);
    // Nothing happens to the user or the profile: no suspension, no deletion.
    expect(fake.userUpdates).toHaveLength(0);
    expect(fake.profileUpdates).toHaveLength(0);
    expect(fake.audits[0]).toMatchObject({
      action: "COURIER_ACCOUNT_CANCELLED",
      metadata: { vendorId: "vendor-1", reason: "Found another driver" },
    });
  });

  it("cancels only a pending activation of this seller", async () => {
    expect(await cancelManagedDriverAccount("vendor-1", "user-seller", "courier-1")).toEqual({
      ok: false,
      error: "not_found",
    });

    fake.profile = managedProfile({ vendorId: null, registrationSource: "INDEPENDENT" });
    expect(await cancelManagedDriverAccount("vendor-1", "user-seller", "courier-1")).toEqual({
      ok: false,
      error: "not_managed",
    });

    fake.profile = managedProfile({ vendorId: null });
    fake.link = pendingLink({ status: "ACTIVE" });
    expect(await cancelManagedDriverAccount("vendor-1", "user-seller", "courier-1")).toEqual({
      ok: false,
      error: "not_pending_activation",
    });

    // Seller A can never cancel Seller B's pending creation.
    fake.link = pendingLink({ vendorId: "vendor-2" });
    expect(await cancelManagedDriverAccount("vendor-1", "user-seller", "courier-1")).toEqual({
      ok: false,
      error: "not_pending_activation",
    });

    expect(fake.linkUpdateMany).toHaveLength(0);
    expect(fake.audits).toHaveLength(0);
  });
});

describe("the driver's own sign-off", () => {
  it("stamps the identity confirmation the driver gave after sign-in", async () => {
    fake.profile = managedProfile();
    expect(await confirmDriverIdentityDetails("user-driver")).toEqual({
      ok: true,
      courierId: "courier-1",
    });
    expect(fake.profileUpdates[0]).toMatchObject({
      where: { id: "courier-1" },
      data: { identityConfirmedAt: expect.any(Date) },
    });
  });

  it("lets the driver correct contact details but never the vetted identity", async () => {
    fake.profile = managedProfile();
    expect(
      await updateManagedDriverDetails("user-driver", {
        phone: "+255714000999",
        emergencyContactName: "Aunt Neema",
      }),
    ).toEqual({ ok: true, courierId: "courier-1" });

    expect(fake.profileUpdates[0].data).toMatchObject({
      phone: "+255714000999",
      emergencyContactName: "Aunt Neema",
    });
    expect(fake.profileUpdates[0].data).not.toHaveProperty("legalName");
    expect(fake.profileUpdates[0].data).not.toHaveProperty("nationalIdNumber");
    expect(fake.profileUpdates[0].data).not.toHaveProperty("region");
    expect(fake.audits[0]).toMatchObject({
      actorId: "user-driver",
      metadata: { event: "driver_details_updated" },
    });
  });

  it("is unreachable for a courier this seller never created", async () => {
    expect(await confirmDriverIdentityDetails("user-driver")).toEqual({
      ok: false,
      error: "not_found",
    });

    fake.profile = managedProfile({ registrationSource: "INDEPENDENT" });
    expect(await confirmDriverIdentityDetails("user-driver")).toEqual({
      ok: false,
      error: "not_managed",
    });
    expect(await updateManagedDriverDetails("user-driver", { phone: "x" })).toEqual({
      ok: false,
      error: "not_managed",
    });
    expect(fake.profileUpdates).toHaveLength(0);
  });
});

describe("association removal", () => {
  it("detaches without deleting anything the courier owns", async () => {
    fake.profile = managedProfile();
    const result = await removeManagedCourierAssociation(
      "vendor-1",
      "user-seller",
      "courier-1",
      "Moving out of town",
    );
    expect(result).toEqual({ ok: true });

    // The profile loses only the ownership pointer — no status change, no deletion.
    expect(fake.profileUpdates).toHaveLength(1);
    expect(fake.profileUpdates[0]).toEqual({
      where: { id: "courier-1" },
      data: { vendorId: null },
    });

    expect(fake.linkUpdateMany[0]).toMatchObject({
      where: { courierId: "courier-1", vendorId: "vendor-1", status: "ACTIVE" },
      data: { status: "REMOVED", removedById: "user-seller", removalReason: "Moving out of town" },
    });
    expect(fake.audits[0]).toMatchObject({
      action: "COURIER_ASSOCIATION_REMOVED",
      metadata: {
        vendorId: "vendor-1",
        registrationSource: "SELLER_MANAGED",
        reason: "Moving out of town",
      },
    });
    expect(fake.notifications[0]).toMatchObject({ userId: "user-driver" });
  });

  it("refuses while a delivery is still in flight and touches nothing", async () => {
    fake.profile = managedProfile();
    fake.shipments = [
      { status: "IN_TRANSIT", assignments: [{ courierId: "courier-1", isActive: true }] },
      { status: "ACCEPTED", assignments: [{ courierId: "courier-1", isActive: true }] },
    ];
    const result = await removeManagedCourierAssociation(
      "vendor-1",
      "user-seller",
      "courier-1",
      "Moving out of town",
    );
    expect(result).toEqual({ ok: false, error: "active_assignments", openShipments: 2 });
    expect(fake.profileUpdates).toHaveLength(0);
    expect(fake.linkUpdateMany).toHaveLength(0);
  });

  it.each([
    "PENDING",
    "READY_FOR_PICKUP",
    "ASSIGNED",
    "ACCEPTED",
    "ARRIVED_AT_PICKUP",
    "PICKED_UP",
    "IN_TRANSIT",
    "OUT_FOR_DELIVERY",
    "ARRIVED_AT_DESTINATION",
  ])("refuses detach while a shipment is %s", async (status) => {
    fake.profile = managedProfile();
    fake.shipments = [{ status, assignments: [{ courierId: "courier-1", isActive: true }] }];
    const result = await removeManagedCourierAssociation(
      "vendor-1",
      "user-seller",
      "courier-1",
      "Moving out of town",
    );
    expect(result).toEqual({ ok: false, error: "active_assignments", openShipments: 1 });
    expect(fake.profileUpdates).toHaveLength(0);
    expect(fake.linkUpdateMany).toHaveLength(0);
    expect(fake.notifications).toHaveLength(0);
  });

  it("refuses detach whenever any active assignment exists, regardless of shipment status", async () => {
    fake.profile = managedProfile();
    fake.shipments = [
      { status: "DELIVERED", assignments: [{ courierId: "courier-1", isActive: true }] },
    ];
    expect(
      await removeManagedCourierAssociation("vendor-1", "user-seller", "courier-1", "r"),
    ).toEqual({ ok: false, error: "active_assignments", openShipments: 1 });
    expect(fake.profileUpdates).toHaveLength(0);
  });

  it("allows detach once the driver's assignment is no longer active", async () => {
    fake.profile = managedProfile();
    fake.shipments = [
      { status: "DELIVERED", assignments: [{ courierId: "courier-1", isActive: false }] },
    ];
    expect(
      await removeManagedCourierAssociation("vendor-1", "user-seller", "courier-1", "r"),
    ).toEqual({ ok: true });
  });

  it("cannot detach an independent courier or another seller's driver", async () => {
    fake.profile = managedProfile({ registrationSource: "INDEPENDENT" });
    expect(
      await removeManagedCourierAssociation("vendor-1", "user-seller", "courier-1", "r"),
    ).toEqual({ ok: false, error: "not_managed" });

    fake.profile = managedProfile({ vendorId: "vendor-2" });
    expect(
      await removeManagedCourierAssociation("vendor-1", "user-seller", "courier-1", "r"),
    ).toEqual({ ok: false, error: "forbidden" });

    fake.profile = null;
    expect(
      await removeManagedCourierAssociation("vendor-1", "user-seller", "courier-1", "r"),
    ).toEqual({ ok: false, error: "not_found" });
    expect(fake.profileUpdates).toHaveLength(0);
  });
});

describe("the owning seller's decision", () => {
  function applicationWith(documents: Array<{ type: string; status: string; createdAt: Date }>) {
    return {
      id: "application-1",
      documents,
    };
  }

  it("an independent courier is unreachable even from a crafted request", async () => {
    // A real independent courier has no vendor pointer: the vendor-scope guard refuses
    // before anything else can run.
    fake.profile = managedProfile({ vendorId: null, registrationSource: "INDEPENDENT" });
    expect(
      await setManagedCourierStatus("vendor-1", "user-seller", "courier-1", "APPROVED"),
    ).toEqual({
      ok: false,
      error: "forbidden",
    });

    // Even a row wearing this vendor's pointer is refused if its provenance says
    // INDEPENDENT — registration source, not the pointer, decides who may approve.
    fake.profile = managedProfile({ registrationSource: "INDEPENDENT" });
    expect(
      await setManagedCourierStatus("vendor-1", "user-seller", "courier-1", "APPROVED"),
    ).toEqual({
      ok: false,
      error: "not_managed",
    });

    // Another seller's driver is equally out of reach.
    fake.profile = managedProfile({ vendorId: "vendor-2" });
    expect(
      await setManagedCourierStatus("vendor-1", "user-seller", "courier-1", "APPROVED"),
    ).toEqual({
      ok: false,
      error: "forbidden",
    });
    expect(fake.profileUpdates).toHaveLength(0);
    expect(fake.applicationUpdates).toHaveLength(0);
  });

  it("rejection demands a reason the driver can act on", async () => {
    fake.profile = managedProfile();
    expect(
      await setManagedCourierStatus("vendor-1", "user-seller", "courier-1", "REJECTED"),
    ).toEqual({
      ok: false,
      error: "rejection_reason_required",
    });
    expect(
      await setManagedCourierStatus("vendor-1", "user-seller", "courier-1", "REJECTED", "   "),
    ).toEqual({
      ok: false,
      error: "rejection_reason_required",
    });
    expect(fake.profileUpdates).toHaveLength(0);
  });

  it("approval demands the driver's own activation first", async () => {
    // The seller may not approve an association the driver never accepted.
    fake.profile = managedProfile();
    fake.link = pendingLink();
    fake.application = applicationWith([
      { type: "NATIONAL_ID", status: "PENDING", createdAt: new Date("2026-12-01") },
      { type: "SELFIE", status: "PENDING", createdAt: new Date("2026-12-01") },
    ]);
    expect(
      await setManagedCourierStatus("vendor-1", "user-seller", "courier-1", "APPROVED"),
    ).toEqual({
      ok: false,
      error: "not_activated",
    });
    expect(fake.profileUpdates).toHaveLength(0);
    expect(fake.applicationUpdates).toHaveLength(0);
  });

  it("approval demands the NIDA and the live selfie and nothing else", async () => {
    fake.profile = managedProfile();
    fake.link = pendingLink({ status: "ACTIVE" });
    fake.application = applicationWith([
      { type: "NATIONAL_ID_FRONT", status: "PENDING", createdAt: new Date("2026-12-01") },
      { type: "NATIONAL_ID_BACK", status: "PENDING", createdAt: new Date("2026-12-01") },
      { type: "SELFIE", status: "PENDING", createdAt: new Date("2026-12-01") },
    ]);

    // No driving licence, no vehicle registration, no vehicle at all — and approval passes.
    const result = await setManagedCourierStatus(
      "vendor-1",
      "user-seller",
      "courier-1",
      "APPROVED",
    );
    expect(result).toEqual({ ok: true });
    expect(fake.profileUpdates[0]).toMatchObject({
      data: { status: "APPROVED", approvedAt: expect.any(Date) },
    });
  });

  it("approval is blocked while the selfie or NIDA is missing, and names the slot", async () => {
    fake.profile = managedProfile();
    fake.link = pendingLink({ status: "ACTIVE" });
    fake.application = applicationWith([
      { type: "NATIONAL_ID_FRONT", status: "PENDING", createdAt: new Date("2026-12-01") },
      { type: "NATIONAL_ID_BACK", status: "PENDING", createdAt: new Date("2026-12-01") },
    ]);

    const result = await setManagedCourierStatus(
      "vendor-1",
      "user-seller",
      "courier-1",
      "APPROVED",
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toBe("approval_documents_not_ready");
    expect(result.blocking?.map((check) => check.type)).toEqual(["SELFIE"]);
    expect(fake.profileUpdates).toHaveLength(0);
  });

  it("approval stamps the newest vetted captures under the seller", async () => {
    fake.profile = managedProfile();
    fake.link = pendingLink({ status: "ACTIVE" });
    const vetted = [
      { type: "NATIONAL_ID_FRONT", status: "REJECTED", createdAt: new Date("2026-12-01") },
      { type: "NATIONAL_ID_FRONT", status: "PENDING", createdAt: new Date("2026-12-05") },
      { type: "NATIONAL_ID_BACK", status: "PENDING", createdAt: new Date("2026-12-05") },
      { type: "SELFIE", status: "PENDING", createdAt: new Date("2026-12-05") },
    ];
    fake.application = applicationWith(vetted);
    fake.documents = [
      { id: "front-old", ...vetted[0] },
      { id: "front-new", ...vetted[1] },
      { id: "back", ...vetted[2] },
      { id: "selfie", ...vetted[3] },
    ];

    const result = await setManagedCourierStatus(
      "vendor-1",
      "user-seller",
      "courier-1",
      "APPROVED",
    );
    expect(result).toEqual({ ok: true });

    const stamped = fake.documentUpdates.map((update) => update.where.id);
    expect(stamped).toEqual(["front-new", "back", "selfie"]);
    for (const update of fake.documentUpdates) {
      expect(update.data).toMatchObject({ status: "APPROVED", reviewedById: "user-seller" });
    }
  });

  it("rejection keeps the reason on the application for the driver", async () => {
    fake.profile = managedProfile();
    fake.application = { id: "application-1", documents: [] };
    const result = await setManagedCourierStatus(
      "vendor-1",
      "user-seller",
      "courier-1",
      "REJECTED",
      "The NIDA photo is unreadable",
    );
    expect(result).toEqual({ ok: true });
    expect(fake.applicationUpdates[0]).toMatchObject({
      where: { id: "application-1" },
      data: {
        status: "REJECTED",
        rejectionReason: "The NIDA photo is unreadable",
        reviewedById: "user-seller",
      },
    });
    expect(fake.notifications[0]).toMatchObject({
      userId: "user-driver",
      titleKey: "delivery.notifications.courierApplicationRejected.title",
    });
    expect(fake.notifications).toHaveLength(1);
    expect(fake.audits[0]).toMatchObject({
      action: "COURIER_REJECTED",
      metadata: { registrationSource: "SELLER_MANAGED" },
    });
  });

  it("deactivation notifies the driver once with the account decision", async () => {
    fake.profile = managedProfile();
    fake.link = pendingLink({ status: "ACTIVE" });
    fake.application = { id: "application-1", documents: [] };

    expect(
      await setManagedCourierStatus("vendor-1", "user-seller", "courier-1", "DEACTIVATED"),
    ).toEqual({ ok: true });
    expect(fake.profileUpdates[0]).toMatchObject({
      data: { status: "DEACTIVATED", deactivatedAt: expect.any(Date) },
    });
    expect(fake.notifications).toHaveLength(1);
    expect(fake.notifications[0]).toMatchObject({
      userId: "user-driver",
      type: "courier_application_deactivated",
      titleKey: "delivery.notifications.courierApplicationDeactivated.title",
      bodyKey: "delivery.notifications.courierApplicationDeactivated.body",
      dedupeKey: expect.stringMatching(/^courier-application:application-1:DEACTIVATED:\d+$/),
      data: { applicationId: "application-1" },
    });
    expect(fake.audits[0]).toMatchObject({ action: "COURIER_DEACTIVATED" });
  });

  it("returning a driver to review notifies them once with the seller's note", async () => {
    fake.profile = managedProfile();
    fake.application = { id: "application-1", documents: [] };

    expect(
      await setManagedCourierStatus(
        "vendor-1",
        "user-seller",
        "courier-1",
        "PENDING",
        "Please send a clearer NIDA photo",
      ),
    ).toEqual({ ok: true });
    expect(fake.applicationUpdates[0]).toMatchObject({
      data: { status: "PENDING_REVIEW", reviewNote: "Please send a clearer NIDA photo" },
    });
    expect(fake.notifications).toHaveLength(1);
    expect(fake.notifications[0]).toMatchObject({
      userId: "user-driver",
      type: "courier_application_pending",
      titleKey: "delivery.notifications.courierApplicationPending.title",
      bodyKey: "delivery.notifications.courierApplicationPending.body",
      dedupeKey: expect.stringMatching(/^courier-application:application-1:PENDING:\d+$/),
      data: { applicationId: "application-1", note: "Please send a clearer NIDA photo" },
    });
    expect(fake.audits[0]).toMatchObject({ action: "COURIER_RESUBMISSION_REQUESTED" });
  });
});
