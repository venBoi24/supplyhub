// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { session } = vi.hoisted(() => ({
  session: { actor: null as null | Record<string, unknown> },
}));

// The header decides the brand destination from the session. Stub the session, the catalog reads
// behind the header, and the widgets that need data of their own, so the brand links themselves —
// header and mobile drawer — render for real.
vi.mock("@/server/auth/session", () => ({
  getSessionActor: async () => session.actor,
}));
vi.mock("@/features/catalog/queries", () => ({
  listCategorySummaries: async () => [],
  listVendorSummaries: async () => [],
}));
vi.mock("@/features/cart/service", () => ({ getCartItemCount: async () => 0 }));
// The real action module wires up next-auth, which cannot load inside jsdom.
vi.mock("@/features/identity/actions", () => ({ signOutAction: vi.fn() }));
vi.mock("@/i18n/server", async () => {
  const { defaultTranslator } = await import("@/i18n/dictionary");
  return { getServerI18n: async () => ({ t: defaultTranslator, locale: "en" }) };
});
vi.mock("@/components/storefront/notifications-bell", () => ({ NotificationsBell: () => null }));
vi.mock("@/components/storefront/search-autocomplete", () => ({ SearchAutocomplete: () => null }));
vi.mock("@/components/storefront/account-menu", () => ({ AccountMenu: () => null }));
vi.mock("@/components/storefront/cart-link", () => ({ CartLink: () => null }));
vi.mock("@/components/storefront/department-menu", () => ({ DepartmentMenu: () => null }));
vi.mock("@/components/storefront/announcement-bar", () => ({ AnnouncementBar: () => null }));
vi.mock("@/i18n/language-switcher", () => ({ LanguageSwitcher: () => null }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

import { AuthFrame } from "@/components/auth/auth-frame";
import { SiteHeader } from "@/components/storefront/site-header";
import { brandHref } from "@/lib/navigation/brand-href";
import { I18nProvider } from "@/i18n/client";
import { UserRole, UserStatus } from "@/generated/prisma/enums";

const buyer = {
  id: "user_1",
  name: "Asha Mwakalinga",
  email: "asha@example.test",
  role: UserRole.CUSTOMER,
  status: UserStatus.ACTIVE,
  vendor: null,
};

function brandLinks() {
  return screen
    .getAllByRole("link", { name: "SupplyHub home" })
    .map((link) => link.getAttribute("href"));
}

async function renderHeader() {
  await act(async () => {
    render(<I18nProvider>{await SiteHeader()}</I18nProvider>);
  });
}

beforeEach(() => {
  session.actor = null;
});

describe("brandHref", () => {
  it("sends a signed-in buyer to the account and a guest to the landing page", () => {
    expect(brandHref(buyer as never)).toBe("/account");
    expect(brandHref(null)).toBe("/");
  });
});

describe("the header brand link", () => {
  it("takes a guest to the landing page", async () => {
    await renderHeader();

    expect(brandLinks()).toEqual(["/"]);
  });

  it("takes a signed-in buyer to their account instead of the landing page", async () => {
    session.actor = buyer;
    await renderHeader();

    expect(brandLinks()).toEqual(["/account"]);
  });

  it("carries the same destination into the mobile drawer", async () => {
    session.actor = buyer;
    await renderHeader();

    fireEvent.click(screen.getByRole("button", { name: /open navigation menu/i }));
    const drawerBrand = within(screen.getByRole("dialog")).getByRole("link", {
      name: "SupplyHub home",
    });

    expect(drawerBrand).toHaveAttribute("href", "/account");
  });
});

describe("the auth screens", () => {
  function renderFrame(homeHref: string) {
    return render(
      <I18nProvider>
        <AuthFrame homeHref={homeHref} registry={<div />} bottomNav={<div />}>
          <div data-testid="form" />
        </AuthFrame>
      </I18nProvider>,
    );
  }

  it("point the brand at the account once someone is signed in", () => {
    renderFrame(brandHref(buyer as never));

    expect(screen.getByTestId("form")).toBeInTheDocument();
    expect(brandLinks()).toEqual(["/account", "/account"]);
  });

  it("keep guests on the landing page", () => {
    renderFrame(brandHref(null));

    expect(brandLinks()).toEqual(["/", "/"]);
  });
});
