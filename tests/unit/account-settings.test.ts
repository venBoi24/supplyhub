// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
  revalidatePath: vi.fn(),
  signOut: vi.fn(),
  getSessionActor: vi.fn(),
  getDatabase: vi.fn(),
  userUpdate: vi.fn(),
  userFindUnique: vi.fn(),
  hashPassword: vi.fn(),
  verifyPassword: vi.fn(),
  consumeRateLimits: vi.fn(),
  getClientAddress: vi.fn(),
}));

vi.mock("next/navigation", () => ({ redirect: state.redirect }));
vi.mock("next/cache", () => ({ revalidatePath: state.revalidatePath }));
// next-auth resolves `next/server` at import time, which node ESM cannot find here.
vi.mock("next-auth", () => ({
  AuthError: class AuthError extends Error {},
}));
vi.mock("@/server/auth/account-tokens", () => ({
  issueAccountToken: vi.fn(),
  consumeAccountToken: vi.fn(),
}));
vi.mock("@/server/email/account-email", () => ({ deliverAccountEmail: vi.fn() }));
vi.mock("@/features/cart/service", () => ({ mergeGuestCartIntoUserCart: vi.fn() }));
vi.mock("@/server/delivery/notifications", () => ({ notifyUser: vi.fn() }));
vi.mock("@/server/auth/config", () => ({ signIn: vi.fn(), signOut: state.signOut }));
vi.mock("@/server/auth/session", () => ({
  getSessionActor: state.getSessionActor,
  getPendingSignIn: vi.fn(async () => null),
}));
vi.mock("@/server/auth/password", () => ({
  hashPassword: state.hashPassword,
  verifyPassword: state.verifyPassword,
}));
vi.mock("@/server/db/client", () => ({ getDatabase: state.getDatabase }));
vi.mock("@/server/security/rate-limit", () => ({
  consumeRateLimits: state.consumeRateLimits,
  getClientAddress: state.getClientAddress,
}));

// Keys instead of copy: the assertions then describe which message the action chose,
// not how it is phrased in English.
vi.mock("@/i18n/server", () => ({
  getServerI18n: async () => ({
    locale: "en",
    dir: "ltr",
    t: (key: string) => key,
    formatDate: (value: unknown) => String(value),
    formatTime: (value: unknown) => String(value),
    formatNumber: (value: unknown) => String(value),
    formatCurrency: (value: unknown) => String(value),
  }),
}));

import {
  changePasswordAction,
  resendVerificationAction,
  updateAccountProfileAction,
} from "@/features/identity/actions";
import { readNotificationLinks } from "@/features/account/notifications";

const actor = { id: "user_1", role: "CUSTOMER", email: "amina@example.com", name: "Amina Juma" };

function form(fields: Record<string, string>): FormData {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) formData.set(key, value);
  return formData;
}

beforeEach(() => {
  vi.clearAllMocks();
  state.getSessionActor.mockResolvedValue(actor);
  state.consumeRateLimits.mockReturnValue(true);
  state.getDatabase.mockReturnValue({
    user: { update: state.userUpdate, findUnique: state.userFindUnique },
  });
});

describe("updateAccountProfileAction", () => {
  it("writes the trimmed name and the normalised phone for the session user", async () => {
    state.userUpdate.mockResolvedValue({});

    const result = await updateAccountProfileAction(
      { status: "idle" },
      form({ name: "  Amina Juma  ", phone: "+255 754 123 456" }),
    );

    expect(result).toEqual({ status: "success", message: "account.settings.profileSaved" });
    expect(state.userUpdate).toHaveBeenCalledWith({
      where: { id: "user_1" },
      data: { name: "Amina Juma", phone: "+255754123456" },
    });
    expect(state.revalidatePath).toHaveBeenCalledWith("/account");
    expect(state.revalidatePath).toHaveBeenCalledWith("/account/settings");
  });

  it("stores a blank phone as NULL instead of an empty string", async () => {
    state.userUpdate.mockResolvedValue({});

    await updateAccountProfileAction({ status: "idle" }, form({ name: "Amina Juma", phone: "  " }));

    expect(state.userUpdate).toHaveBeenCalledWith({
      where: { id: "user_1" },
      data: { name: "Amina Juma", phone: null },
    });
  });

  it("rejects an unusable name without touching the database", async () => {
    const result = await updateAccountProfileAction(
      { status: "idle" },
      form({ name: "A", phone: "+255754123456" }),
    );

    expect(result.status).toBe("error");
    expect(result.fieldErrors?.name).toBe("validation.minCharacters");
    expect(state.userUpdate).not.toHaveBeenCalled();
  });

  it("refuses a phone that cannot be read as an international number", async () => {
    const result = await updateAccountProfileAction(
      { status: "idle" },
      form({ name: "Amina Juma", phone: "not a phone" }),
    );

    expect(result.status).toBe("error");
    expect(result.fieldErrors?.phone).toBeDefined();
    expect(state.userUpdate).not.toHaveBeenCalled();
  });

  it("stops when there is no session and never trusts a user id from the form", async () => {
    state.getSessionActor.mockResolvedValue(null);

    const result = await updateAccountProfileAction(
      { status: "idle" },
      form({ name: "Someone Else", phone: "+255754123456", id: "user_2" }),
    );

    expect(result).toEqual({ status: "error", message: "account.settings.signInAgain" });
    expect(state.userUpdate).not.toHaveBeenCalled();
  });

  it("holds the write back when the account hits its rate limit", async () => {
    state.consumeRateLimits.mockReturnValue(false);

    const result = await updateAccountProfileAction(
      { status: "idle" },
      form({ name: "Amina Juma", phone: "+255754123456" }),
    );

    expect(result).toEqual({ status: "error", message: "account.settings.profileRateLimited" });
    expect(state.userUpdate).not.toHaveBeenCalled();
  });
});

describe("changePasswordAction", () => {
  const fields = {
    currentPassword: "twelve-characters",
    password: "seventeen-characters!",
    confirmPassword: "seventeen-characters!",
  };

  it("checks the stored hash, bumps sessionVersion and signs the account out", async () => {
    state.userFindUnique.mockResolvedValue({
      passwordHash: "stored-hash",
      status: "ACTIVE",
    });
    state.verifyPassword.mockResolvedValue(true);
    state.hashPassword.mockResolvedValue("fresh-hash");
    state.userUpdate.mockResolvedValue({});

    await changePasswordAction({ status: "idle" }, form(fields));

    expect(state.verifyPassword).toHaveBeenCalledWith("stored-hash", "twelve-characters");
    expect(state.userUpdate).toHaveBeenCalledWith({
      where: { id: "user_1" },
      data: { passwordHash: "fresh-hash", sessionVersion: { increment: 1 } },
    });
    expect(state.signOut).toHaveBeenCalledWith({ redirectTo: "/sign-in?password=changed" });
  });

  it("reports the failure on the current-password field when it does not match", async () => {
    state.userFindUnique.mockResolvedValue({ passwordHash: "stored-hash", status: "ACTIVE" });
    state.verifyPassword.mockResolvedValue(false);

    const result = await changePasswordAction({ status: "idle" }, form(fields));

    expect(result).toEqual({
      status: "error",
      fieldErrors: { currentPassword: "account.settings.passwordIncorrect" },
    });
    expect(state.userUpdate).not.toHaveBeenCalled();
    expect(state.signOut).not.toHaveBeenCalled();
  });

  it("does not invent a password for a social account that has none", async () => {
    state.userFindUnique.mockResolvedValue({ passwordHash: null, status: "ACTIVE" });

    const result = await changePasswordAction({ status: "idle" }, form(fields));

    expect(result).toEqual({ status: "error", message: "account.settings.passwordUseReset" });
    expect(state.verifyPassword).not.toHaveBeenCalled();
    expect(state.userUpdate).not.toHaveBeenCalled();
  });

  it("refuses a suspended account even with the right password", async () => {
    state.userFindUnique.mockResolvedValue({ passwordHash: "stored-hash", status: "SUSPENDED" });

    const result = await changePasswordAction({ status: "idle" }, form(fields));

    expect(result).toEqual({ status: "error", message: "account.settings.signInAgain" });
    expect(state.verifyPassword).not.toHaveBeenCalled();
  });

  it("requires both new password entries to agree", async () => {
    const result = await changePasswordAction(
      { status: "idle" },
      form({ ...fields, confirmPassword: "something-else-entirely" }),
    );

    expect(result.status).toBe("error");
    expect(result.fieldErrors?.confirmPassword).toBe("validation.passwordsDoNotMatch");
    expect(state.userFindUnique).not.toHaveBeenCalled();
  });
});

describe("readNotificationLinks", () => {
  it("accepts only the two references the inbox knows how to route", () => {
    expect(
      readNotificationLinks({
        orderNumber: "SH-20261206-ABC234",
        shipmentNumber: "SHP-24",
        sessionId: "secret",
      }),
    ).toEqual({ shipmentNumber: "SHP-24", orderNumber: "SH-20261206-ABC234" });
  });

  it("drops a malformed order number so it can never become a link", () => {
    expect(readNotificationLinks({ orderNumber: "../../admin" })).toEqual({
      shipmentNumber: undefined,
      orderNumber: undefined,
    });
  });

  it("tolerates missing, oversized and non-object payloads", () => {
    expect(readNotificationLinks(null)).toEqual({});
    expect(readNotificationLinks("shipment")).toEqual({});
    expect(
      readNotificationLinks({ shipmentNumber: "x".repeat(40) }).shipmentNumber,
    ).toBeUndefined();
  });
});

describe("resendVerificationAction", () => {
  it("sends the mail and lands the buyer back on the settings page that asked for it", async () => {
    state.userFindUnique.mockResolvedValue({
      id: "user_1",
      email: "amina@example.com",
      emailVerifiedAt: null,
      status: "ACTIVE",
    });

    await expect(resendVerificationAction()).rejects.toThrow(
      "redirect:/account/settings?verification=sent",
    );
  });

  it("reports the slow-down on the same page when the limit is spent", async () => {
    state.consumeRateLimits.mockReturnValue(false);

    await expect(resendVerificationAction()).rejects.toThrow(
      "redirect:/account/settings?verification=slow-down",
    );
    expect(state.userFindUnique).not.toHaveBeenCalled();
  });
});
