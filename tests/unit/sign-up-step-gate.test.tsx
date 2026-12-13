// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { defaultTranslator } from "@/i18n/dictionary";

const t = defaultTranslator;

vi.mock("@/i18n/client", () => ({ useT: () => defaultTranslator }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/components/auth/social-sign-in-buttons", () => ({
  SocialSignInButtons: () => null,
}));
vi.mock("@/features/identity/actions", () => ({
  signUpAction: async () => ({ status: "idle" }),
}));
vi.mock("@/features/legal/actions", () => ({ acceptLegalDocumentsAction: vi.fn() }));

import { SignUpForm } from "@/components/auth/sign-up-form";

function stepHeading() {
  return document.getElementById("sign-up-step-heading")?.textContent;
}

describe("SignUpForm step gate", () => {
  it("refuses to leave the details step while the password is under the minimum", () => {
    render(<SignUpForm initialAccountType="BUYER" />);

    expect(stepHeading()).toBe(t("auth.stepBasics"));

    fireEvent.input(document.getElementById("sign-up-name") as HTMLElement, {
      target: { value: "Amina Mkwava" },
    });
    fireEvent.input(document.getElementById("sign-up-email") as HTMLElement, {
      target: { value: "amina@example.com" },
    });
    fireEvent.input(document.getElementById("sign-up-password") as HTMLElement, {
      target: { value: "elevenchars" },
    });
    fireEvent.input(document.getElementById("sign-up-confirm-password") as HTMLElement, {
      target: { value: "elevenchars" },
    });

    fireEvent.click(screen.getByRole("button", { name: t("common.next") }));

    expect(stepHeading()).toBe(t("auth.stepBasics"));
    expect(
      (document.getElementById("sign-up-password") as HTMLInputElement).validationMessage,
    ).toBe(t("validation.minCharacters", { min: 12 }));
  });

  it("advances once the password meets the minimum", () => {
    render(<SignUpForm initialAccountType="BUYER" />);

    fireEvent.input(document.getElementById("sign-up-name") as HTMLElement, {
      target: { value: "Amina Mkwava" },
    });
    fireEvent.input(document.getElementById("sign-up-email") as HTMLElement, {
      target: { value: "amina@example.com" },
    });
    fireEvent.input(document.getElementById("sign-up-password") as HTMLElement, {
      target: { value: "twelve-chars" },
    });
    fireEvent.input(document.getElementById("sign-up-confirm-password") as HTMLElement, {
      target: { value: "twelve-chars" },
    });

    fireEvent.click(screen.getByRole("button", { name: t("common.next") }));

    expect(stepHeading()).toBe(t("auth.stepReview"));
  });

  it("stops a confirmation mismatch even when both passwords are long enough", () => {
    render(<SignUpForm initialAccountType="BUYER" />);

    fireEvent.input(document.getElementById("sign-up-name") as HTMLElement, {
      target: { value: "Amina Mkwava" },
    });
    fireEvent.input(document.getElementById("sign-up-email") as HTMLElement, {
      target: { value: "amina@example.com" },
    });
    fireEvent.input(document.getElementById("sign-up-password") as HTMLElement, {
      target: { value: "twelve-chars" },
    });
    fireEvent.input(document.getElementById("sign-up-confirm-password") as HTMLElement, {
      target: { value: "twelve-other" },
    });

    fireEvent.click(screen.getByRole("button", { name: t("common.next") }));

    expect(stepHeading()).toBe(t("auth.stepBasics"));
  });
});
