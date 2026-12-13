// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- In-memory Prisma facade; no database is contacted. */

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const state = vi.hoisted(() => ({
  db: {} as any,
  tx: {} as any,
  takenSlugs: [] as string[],
  acceptance: [] as any[],
}));

vi.mock("@/server/db/client", () => ({ getDatabase: () => state.db }));
vi.mock("@/server/legal/acceptance", () => ({
  recordRegistrationAcceptance: vi.fn(async (transaction: any, input: any) => {
    state.acceptance.push([transaction, input]);

    return [];
  }),
}));

import { createSellerAccount } from "@/server/vendors/registration";

function makeDb() {
  const tx = {
    user: {
      create: vi.fn(async ({ data }: any) => ({ id: "seller-user-1", ...data })),
    },
    vendor: {
      create: vi.fn(async ({ data }: any) => ({ id: "vendor-1", ...data })),
    },
  };

  const db = {
    // The shared client is only allowed to probe slug availability before the transaction opens.
    user: { create: vi.fn() },
    vendor: {
      findUnique: vi.fn(async ({ where }: any) =>
        state.takenSlugs.includes(where.slug) ? { id: "other-vendor" } : null,
      ),
    },
    $transaction: vi.fn(async (callback: any) => callback(tx)),
  };

  state.tx = tx;

  return db;
}

const input = {
  name: "Amina Juma",
  email: "amina@example.com",
  phone: "+255754123456",
  passwordHash: "hashed-password",
  locale: "en",
  acceptedAt: new Date("2026-12-11T09:00:00.000Z"),
  affirmed: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  state.takenSlugs = [];
  state.acceptance = [];
  state.db = makeDb();
});

describe("createSellerAccount", () => {
  it("opens the application row and leaves the role for the administrator decision", async () => {
    const account = await createSellerAccount(input);

    expect(account).toEqual({
      userId: "seller-user-1",
      vendorId: "vendor-1",
      slug: "amina-juma",
    });

    const userData = state.tx.user.create.mock.calls[0][0].data;
    expect(userData.role).toBeUndefined();
    expect(userData.passwordHash).toBe("hashed-password");

    const vendorData = state.tx.vendor.create.mock.calls[0][0].data;
    expect(vendorData.ownerId).toBe("seller-user-1");
    expect(vendorData.status).toBe("ONBOARDING");
    expect(vendorData.slug).toBe("amina-juma");
    // Step two has not happened yet, so no step may look finished.
    expect(vendorData.companyCompletedAt).toBeUndefined();
    expect(vendorData.shopCompletedAt).toBeUndefined();
    expect(vendorData.verificationSubmittedAt).toBeUndefined();
  });

  it("reserves a different handle when the first one is taken", async () => {
    state.takenSlugs = ["amina-juma"];

    const account = await createSellerAccount(input);

    expect(account.slug).not.toBe("amina-juma");
    expect(account.slug.startsWith("amina-juma-")).toBe(true);
  });

  it("writes both rows inside one transaction", async () => {
    await createSellerAccount(input);

    expect(state.db.$transaction).toHaveBeenCalledTimes(1);
    expect(state.db.user.create).not.toHaveBeenCalled();
    expect(state.tx.user.create).toHaveBeenCalledTimes(1);
    expect(state.tx.vendor.create).toHaveBeenCalledTimes(1);
  });

  it("lets a failed application row reject the whole account write", async () => {
    state.tx.vendor.create.mockRejectedValueOnce(
      Object.assign(new Error("duplicate slug"), { code: "P2002" }),
    );

    await expect(createSellerAccount(input)).rejects.toThrow("duplicate slug");
  });

  it("leaves no acceptance of any kind on an application nobody affirmed", async () => {
    await createSellerAccount(input);

    // The service is handed the affirmation and nothing else; the writer is what refuses to record it.
    expect(state.acceptance).toHaveLength(1);
    expect(state.acceptance[0]?.[1]).toMatchObject({ affirmed: false });
  });

  it("couples the affirmation to the account write instead of opening a second transaction", async () => {
    await createSellerAccount({ ...input, affirmed: true });

    expect(state.db.$transaction).toHaveBeenCalledTimes(1);
    expect(state.acceptance).toHaveLength(1);

    const [transaction, acceptance] = state.acceptance[0];
    expect(transaction).toBe(state.tx);
    expect(acceptance).toMatchObject({
      subjectReference: "seller-user-1",
      flow: "SELLER_SIGN_UP",
      links: { vendorId: "vendor-1" },
      locale: "en",
      affirmed: true,
    });
    expect(acceptance.role).toBeUndefined();
    expect(acceptance.documentCodes).toBeUndefined();
  });
});
