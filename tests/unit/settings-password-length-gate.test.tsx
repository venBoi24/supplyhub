// @vitest-environment jsdom

import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { defaultTranslator } from "@/i18n/dictionary";

const t = defaultTranslator;

vi.mock("@/i18n/client", () => ({ useT: () => defaultTranslator }));
vi.mock("@/features/identity/actions", () => ({
  changePasswordAction: async () => ({ status: "idle" }),
  updateAccountProfileAction: async () => ({ status: "idle" }),
}));

import { PasswordForm } from "@/components/account/settings-forms";

function input(id: string) {
  return document.getElementById(id) as HTMLInputElement;
}

function type(id: string, value: string) {
  fireEvent.input(input(id), { target: { value } });
}

describe("settings change-password length gate", () => {
  it("blocks the new password below the sign-up minimum", () => {
    render(<PasswordForm />);
    type("account-new-password", "elevenchars");

    expect(input("account-new-password").getAttribute("minlength")).toBe("12");
    expect(input("account-new-password").validity.customError).toBe(true);
    expect(input("account-new-password").checkValidity()).toBe(false);
    expect(input("account-new-password").validationMessage).toBe(
      t("validation.minCharacters", { min: 12 }),
    );
  });

  it("clears once the new password reaches twelve characters", () => {
    render(<PasswordForm />);
    type("account-new-password", "elevenchars");
    type("account-new-password", "twelve-chars");

    expect(input("account-new-password").validity.customError).toBe(false);
    expect(input("account-new-password").checkValidity()).toBe(true);
  });

  it("gates the confirmation field the same way", () => {
    render(<PasswordForm />);
    type("account-confirm-password", "short");

    expect(input("account-confirm-password").validity.customError).toBe(true);
    expect(input("account-confirm-password").checkValidity()).toBe(false);
  });

  it("still accepts a shorter current password, so legacy accounts can sign in", () => {
    render(<PasswordForm />);
    type("account-current-password", "legacy9");

    expect(input("account-current-password").getAttribute("minlength")).toBe(null);
    expect(input("account-current-password").validity.customError).toBe(false);
    expect(input("account-current-password").checkValidity()).toBe(true);
  });

  it("refuses to submit while the new password is short, and submits once it is long enough", () => {
    render(<PasswordForm />);
    const form = document.querySelector("form") as HTMLFormElement;
    const submits: string[] = [];
    form.addEventListener("submit", () => submits.push("submitted"));

    type("account-current-password", "oldpassword1");
    type("account-new-password", "elevenchars");
    type("account-confirm-password", "elevenchars");
    form.requestSubmit();
    expect(submits).toEqual([]);

    type("account-new-password", "brandnewpasswo");
    type("account-confirm-password", "brandnewpasswo");
    form.requestSubmit();
    expect(submits).toEqual(["submitted"]);
  });

  it("shows the new-password fields with a reveal control, unlike the current password", () => {
    render(<PasswordForm />);
    const toggles = [...document.querySelectorAll("button[aria-label]")].map((b) =>
      b.getAttribute("aria-label"),
    );

    expect(toggles).toEqual([t("auth.showPassword"), t("auth.showPassword")]);
    expect(input("account-current-password").type).toBe("password");
    expect(input("account-new-password").type).toBe("password");
  });
});
