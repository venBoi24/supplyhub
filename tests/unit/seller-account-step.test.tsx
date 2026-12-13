// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

/**
 * Seller registration page one.
 *
 * The brief for this surface was structural, not functional: the same fields, the same action and the
 * same rules the shared sign-up wizard already used for a seller, moved onto their own URL so the
 * stepper, Back and a refresh behave the way the courier application does. So this suite asks two
 * things — that the page is shaped like a courier step, and that nothing about what it sends changed.
 */

vi.mock("next/navigation", () => ({
  usePathname: () => "/vendor/register/account",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
}));
vi.mock("@/i18n/server", async () => {
  const { defaultTranslator } = await import("@/i18n/dictionary");
  return { getServerI18n: async () => ({ t: defaultTranslator, locale: "en" }) };
});
vi.mock("@/features/identity/actions", () => ({ signUpAction: vi.fn() }));
vi.mock("@/features/legal/actions", () => ({
  acceptLegalDocumentsAction: vi.fn(),
}));
// An async Server Component; react-dom cannot await it inside the client tree this suite builds.
vi.mock("@/components/storefront/skip-link", () => ({
  SkipLink: () => <a href="#main">skip</a>,
}));

import { OnboardingStepper } from "@/components/vendor/onboarding-stepper";
import { SellerAccountStepForm } from "@/components/vendor/seller-account-step-form";
import SellerRegisterLayout from "@/app/(vendor-register)/vendor/register/layout";
import { I18nProvider } from "@/i18n/client";
import { emptyOnboardingState } from "@/features/vendors/onboarding";
import { defaultTranslator as t } from "@/i18n/dictionary";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@/features/identity/validation";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const pageSource = read("src/app/(vendor-register)/vendor/register/account/page.tsx");
const layoutSource = read("src/app/(vendor-register)/vendor/register/layout.tsx");

async function renderServer(ui: Promise<React.ReactElement>) {
  await act(async () => {
    render(<I18nProvider>{await ui}</I18nProvider>);
  });
}

function renderClient(ui: React.ReactElement) {
  return render(<I18nProvider>{ui}</I18nProvider>);
}

function field(label: string) {
  return screen.getByLabelText(label) as HTMLInputElement;
}

describe("the seller account step", () => {
  it("carries the courier page's progress: step one of four, with nothing reachable yet", async () => {
    await renderServer(
      Promise.resolve(OnboardingStepper({ state: emptyOnboardingState(), active: "account" })),
    );

    expect(
      screen.getByText(
        t("studio.onboarding.stepOf", { current: "1", total: "4", step: "Account" }),
      ),
    ).toBeInTheDocument();

    const bar = screen.getByRole("progressbar");
    expect(bar).toHaveAttribute(
      "aria-label",
      t("studio.onboarding.progressAria", { done: "0", total: "4" }),
    );
    expect(bar).toHaveAttribute("aria-valuenow", "1");

    const chips = screen.getAllByRole("listitem");
    // The courier page's numbered chips: 1 through 4, Account first and current.
    expect(chips.map((chip) => chip.textContent)).toEqual([
      "1Account",
      "2Company",
      "3Shop",
      "4Verification",
    ]);
    expect(chips[0]?.querySelector("[aria-current='step']")).not.toBeNull();

    // An applicant with no account cannot open a later step, so the bar points at nothing yet.
    for (const chip of chips.slice(1)) {
      expect(chip.querySelector("a")).toBeNull();
    }
  });

  it("asks for the fields the shared wizard asked for and sends the seller marker", () => {
    renderClient(<SellerAccountStepForm />);

    for (const name of ["name", "email", "phone", "password", "confirmPassword"]) {
      expect(document.querySelector(`form [name="${name}"]`), name).not.toBeNull();
    }

    expect(document.querySelector('input[type="hidden"][name="accountType"]')).toHaveValue(
      "SELLER",
    );

    expect(field(t("auth.name"))).toBeRequired();
    expect(field(t("auth.email"))).toBeRequired();
    expect(field(t("auth.password"))).toBeRequired();
    expect(field(t("auth.confirmPassword"))).toBeRequired();

    // The seller schema accepts an absent phone; only the courier steps demand one.
    expect(field(t("auth.phone"))).not.toBeRequired();
  });

  it("refuses a password the server would refuse, on the page that owns it", () => {
    renderClient(<SellerAccountStepForm />);

    const password = field(t("auth.password"));
    const confirm = field(t("auth.confirmPassword"));
    const minCharacters = t("validation.minCharacters", { min: PASSWORD_MIN_LENGTH });

    expect(password).toHaveAttribute("minlength", String(PASSWORD_MIN_LENGTH));
    expect(password).toHaveAttribute("maxlength", String(PASSWORD_MAX_LENGTH));
    expect(confirm).toHaveAttribute("minlength", String(PASSWORD_MIN_LENGTH));
    expect(screen.getByText(minCharacters)).toBeInTheDocument();

    fireEvent.input(password, { target: { value: "elevenchars" } });
    expect(password.checkValidity()).toBe(false);
    expect(password.validationMessage).toBe(minCharacters);

    // A mismatch is caught while it is still this page's problem, not after an account is half-built.
    fireEvent.input(password, { target: { value: "twelve-characters" } });
    fireEvent.input(confirm, { target: { value: "twelve-character" } });
    expect(confirm.checkValidity()).toBe(false);
    expect(confirm.validationMessage).toBe(t("validation.passwordsDoNotMatch"));

    fireEvent.input(confirm, { target: { value: "twelve-characters" } });
    expect(confirm.checkValidity()).toBe(true);
  });

  it("keeps the courier page's navigation: Continue submits, Back returns to the role choice", () => {
    renderClient(<SellerAccountStepForm />);

    expect(
      screen.getByRole("button", { name: t("studio.onboarding.continue") }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: new RegExp(t("studio.onboarding.back")) }),
    ).toHaveAttribute("href", "/sign-up");
  });
});

describe("the seller registration frame", () => {
  it("is the courier-shaped page: SupplyHub bar, one column, no studio navigation", async () => {
    await renderServer(Promise.resolve(SellerRegisterLayout({ children: <div /> })));

    const header = document.querySelector("header");
    expect(header?.textContent).toContain("SupplyHub");
    // The role word under the mark, the way the courier bar reads "Courier" there. Matching the whole
    // subtitle matters because the studio name contains this word, so a substring check would pass
    // with either one rendered.
    const subtitle = header?.querySelectorAll("p")[1];
    expect(subtitle?.textContent).toBe(t("account.role.vendor"));
    expect(subtitle?.textContent).not.toContain(t("studio.title"));
    expect(header?.querySelector('a[href="/sign-in?next=%2Fvendor%2Fonboarding"]')).not.toBeNull();

    // 16px fields below `lg`, and nothing from a studio the applicant does not have yet.
    expect(document.querySelector("main .mobile-fields")).not.toBeNull();
    expect(document.querySelector("nav")).toBeNull();
    expect(document.querySelector(".studio-bottom-nav")).toBeNull();
  });
});

describe("the seller account page composition", () => {
  // The inner server component is not exported, and react-dom cannot await one inside a client tree,
  // so the assembly order of a page is read off its source instead of a rendered tree.
  const order = [
    '<OnboardingStepper state={emptyOnboardingState()} active="account" />',
    "<StudioPageHead",
    'title={t("studio.onboarding.accountTitle")}',
    'note={t("studio.onboarding.accountNote")}',
    'className="max-w-3xl rounded-xl border border-border bg-surface p-5 sm:p-8"',
    "<SellerAccountStepForm",
    '<Notice tone="info"',
    'href="/sign-in?next=%2Fvendor%2Fonboarding"',
  ];

  it("hangs the stepper, the heading, the card and the sign-in notice in courier order", () => {
    let cursor = -1;
    for (const needle of order) {
      const found = pageSource.indexOf(needle, cursor + 1);
      expect(found, needle).toBeGreaterThan(cursor);
      cursor = found;
    }
  });

  it("sends someone who already signed in to the step their application stopped at", () => {
    expect(pageSource).toMatch(/getSessionActor\(\)/);
    expect(pageSource).toMatch(/if \(actor\) \{\s*redirect\("\/vendor\/onboarding"\);/);
    expect(pageSource).toMatch(/export const instant = false;/);
  });

  it("lives outside the studio route group so it never inherits the studio shell", () => {
    expect(pageSource).not.toContain("StudioShell");
    expect(layoutSource).not.toContain("StudioShell");
    expect(layoutSource).toContain("mobile-fields");
    expect(layoutSource).toMatch(/export const instant = false;/);
  });
});
