// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

import { AuthError } from "next-auth";

import { Prisma } from "@/generated/prisma/client";

const state = vi.hoisted(() => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
  signIn: vi.fn(),
  signOut: vi.fn(),
  getDatabase: vi.fn(),
  userCreate: vi.fn(),
  createSellerAccount: vi.fn(),
  issueToken: vi.fn(),
  deliverEmail: vi.fn(),
  hashPassword: vi.fn(),
  consumeRateLimits: vi.fn(),
  getClientAddress: vi.fn(),
  getServerI18n: vi.fn(),
}));

vi.mock("next/navigation", () => ({ redirect: state.redirect }));

vi.mock("next-auth", () => ({
  AuthError: class AuthError extends Error {},
}));

vi.mock("@/server/auth/config", () => ({
  signIn: state.signIn,
  signOut: state.signOut,
}));

vi.mock("@/server/auth/password", () => ({ hashPassword: state.hashPassword }));

vi.mock("@/server/auth/session", () => ({
  getSessionActor: vi.fn(),
  getPendingSignIn: vi.fn(async () => null),
}));

vi.mock("@/server/auth/account-tokens", () => ({
  issueAccountToken: state.issueToken,
  consumeAccountToken: vi.fn(),
}));

vi.mock("@/server/email/account-email", () => ({ deliverAccountEmail: state.deliverEmail }));

vi.mock("@/features/cart/service", () => ({ mergeGuestCartIntoUserCart: vi.fn() }));

vi.mock("@/server/db/client", () => ({ getDatabase: state.getDatabase }));

vi.mock("@/server/vendors/registration", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/vendors/registration")>();
  return { ...actual, createSellerAccount: state.createSellerAccount };
});

vi.mock("@/server/security/rate-limit", () => ({
  consumeRateLimits: state.consumeRateLimits,
  getClientAddress: state.getClientAddress,
}));

vi.mock("@/i18n/server", () => ({ getServerI18n: state.getServerI18n }));

import { mergeGuestCartIntoUserCart } from "@/features/cart/service";
import { signUpAction } from "@/features/identity/actions";

const baseFields: Record<string, string> = {
  name: "Amina Juma",
  email: "amina@example.com",
  phone: "+255 754 123 456",
  accountType: "BUYER",
  password: "twelve-characters",
  confirmPassword: "twelve-characters",
};

function buildForm(overrides: Record<string, string> = {}): FormData {
  const formData = new FormData();

  for (const [key, value] of Object.entries({ ...baseFields, ...overrides })) {
    formData.set(key, value);
  }

  return formData;
}

function duplicateEmailError(): Error & { code?: string } {
  // The guard is an `instanceof` check, so a plain object with the code would sail past it.
  const error = Object.create(Prisma.PrismaClientKnownRequestError.prototype) as Error & {
    code?: string;
  };
  error.code = "P2002";
  return error;
}

beforeEach(() => {
  vi.clearAllMocks();

  state.getServerI18n.mockResolvedValue({
    t: (key: string) => key,
    formatDate: (value: Date) => value.toISOString(),
  });
  // The buyer account and the acceptance that authorises it are created in one transaction, so the
  // stub offers the shape the action walks: a client that is also its own transaction.
  interface FakeClient {
    user: { create: typeof state.userCreate };
    $transaction: (run: (client: FakeClient) => Promise<unknown>) => Promise<unknown>;
  }
  const database: FakeClient = {
    user: { create: state.userCreate },
    $transaction: async (run) => run(database),
  };
  state.getDatabase.mockReturnValue(database);
  state.userCreate.mockResolvedValue({ id: "buyer-1", email: "amina@example.com" });
  state.signIn.mockResolvedValue(undefined);
  state.signOut.mockResolvedValue(undefined);
  state.hashPassword.mockResolvedValue("hashed-password");
  state.issueToken.mockResolvedValue("a".repeat(43));
  state.deliverEmail.mockResolvedValue(undefined);
  vi.mocked(mergeGuestCartIntoUserCart).mockResolvedValue(undefined);
  state.createSellerAccount.mockResolvedValue({
    userId: "seller-user-1",
    vendorId: "vendor-1",
    slug: "amina-juma",
  });
  state.consumeRateLimits.mockReturnValue(true);
  state.getClientAddress.mockResolvedValue("127.0.0.1");
});

describe("shared sign-up action", () => {
  it("keeps buyer registration on the sign-in hand-off", async () => {
    await expect(
      signUpAction({ status: "idle" }, buildForm({ accountType: "BUYER", phone: "" })),
    ).rejects.toThrow("redirect:/sign-in?created=1");

    expect(state.userCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ email: "amina@example.com" }),
      }),
    );
    expect(state.hashPassword).toHaveBeenCalledWith("twelve-characters");
    expect(state.signIn).not.toHaveBeenCalled();
    expect(state.deliverEmail).toHaveBeenCalledWith(
      expect.objectContaining({ purpose: "verification", to: "amina@example.com" }),
    );
  });

  it("continues seller registration into onboarding with an open session", async () => {
    await expect(
      signUpAction({ status: "idle" }, buildForm({ accountType: "SELLER", phone: "" })),
    ).rejects.toThrow("redirect:/vendor/onboarding");

    expect(state.createSellerAccount).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Amina Juma",
        email: "amina@example.com",
        phone: null,
        passwordHash: "hashed-password",
        // The registration moment is decided on the server and carried into the seller service, which
        // writes the evidence beside the account row. Nothing was ticked here, so nothing is affirmed.
        affirmed: false,
      }),
    );
    expect(state.userCreate).not.toHaveBeenCalled();
    expect(state.signIn).toHaveBeenCalledWith(
      "credentials",
      expect.objectContaining({ email: "amina@example.com", redirect: false }),
    );
  });

  it("keeps the seller account when the automatic session cannot open", async () => {
    state.signIn.mockRejectedValueOnce(new AuthError("Access denied"));

    await expect(
      signUpAction({ status: "idle" }, buildForm({ accountType: "SELLER", phone: "" })),
    ).rejects.toThrow("redirect:/sign-in?created=1");

    expect(state.createSellerAccount).toHaveBeenCalledTimes(1);
  });

  it("reports a duplicate seller email without opening a session", async () => {
    state.createSellerAccount.mockRejectedValueOnce(duplicateEmailError());

    const result = await signUpAction(
      { status: "idle" },
      buildForm({ accountType: "SELLER", phone: "" }),
    );

    expect(result).toEqual({ status: "error", message: "auth.errors.signUpFailed" });
    expect(state.signIn).not.toHaveBeenCalled();
  });

  it("refuses a courier role instead of collecting delivery details here", async () => {
    const result = await signUpAction(
      { status: "idle" },
      buildForm({ accountType: "COURIER", legalName: "Amina Juma", vehicleType: "MOTORCYCLE" }),
    );

    // Delivery registration moved to /courier/register/*, one URL per step, so the shared form
    // must reject the role rather than half-process it and strand the applicant.
    expect(result).toEqual({
      status: "error",
      fieldErrors: { accountType: "validation.chooseAccountType" },
    });
    expect(state.userCreate).not.toHaveBeenCalled();
    expect(state.createSellerAccount).not.toHaveBeenCalled();
    expect(state.hashPassword).not.toHaveBeenCalled();
  });
});
