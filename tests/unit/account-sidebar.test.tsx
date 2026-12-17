// @vitest-environment jsdom

import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { defaultTranslator } from "@/i18n/dictionary";

// The rail is a server component, so its translator comes from the server context.
// The nav inside it is a client component that reads the route, which jsdom never provides.
vi.mock("next/navigation", () => ({
  usePathname: () => "/account",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("@/i18n/server", () => ({
  getServerI18n: async () => ({
    locale: "en",
    dir: "ltr",
    t: defaultTranslator,
    formatDate: (value: unknown) => String(value),
    formatTime: (value: unknown) => String(value),
    formatNumber: (value: unknown) => String(value),
    formatCurrency: (value: unknown) => String(value),
  }),
}));

import { AccountSidebar } from "@/components/account/account-sidebar";
import type { AccountSidebarProfile } from "@/components/account/account-sidebar";
import { I18nProvider } from "@/i18n/client";

const BUYER: AccountSidebarProfile = {
  name: "Amina Mkwava",
  email: "amina@example.com",
  role: "CUSTOMER",
  status: "ACTIVE",
  emailVerifiedAt: new Date("2026-01-02T00:00:00Z"),
  vendor: null,
};

async function renderSidebar(profile: AccountSidebarProfile) {
  return render(<I18nProvider>{await AccountSidebar({ profile, unreadCount: 0 })}</I18nProvider>);
}

describe("AccountSidebar", () => {
  it("keeps every buyer destination in one list with no More section", async () => {
    await renderSidebar(BUYER);

    const nav = screen.getByRole("navigation", { name: "Account menu" });

    expect(within(nav).queryByRole("link", { name: "More" })).toBeNull();
    // Deliveries used to sit behind the More section; it is a first-class destination now.
    expect(within(nav).getByRole("link", { name: "Deliveries" })).toHaveAttribute(
      "href",
      "/account/deliveries",
    );
    expect(
      within(nav)
        .getAllByRole("link")
        .map((link) => link.getAttribute("href")),
    ).toEqual([
      "/account",
      "/account/wishlist",
      "/account/notifications",
      "/account/orders",
      "/account/deliveries",
      "/cart",
      "/account/settings",
      "/legal",
    ]);
  });

  it("shows no workspace to a plain buyer", async () => {
    await renderSidebar(BUYER);

    expect(screen.queryByText("Workspaces")).toBeNull();
    expect(screen.queryByRole("link", { name: "Studio workspace" })).toBeNull();
  });

  it("gives a shop owner the studio workspace without opening it to everyone", async () => {
    await renderSidebar({ ...BUYER, vendor: { name: "Karanga Studio" } });

    expect(screen.getByText("Workspaces")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Studio workspace" })).toHaveAttribute(
      "href",
      "/vendor",
    );
  });

  it("gives an administrator the vendor applications workspace only", async () => {
    await renderSidebar({ ...BUYER, role: "ADMIN" });

    expect(screen.getByRole("link", { name: "Vendor applications" })).toHaveAttribute(
      "href",
      "/admin/vendors",
    );
    expect(screen.queryByRole("link", { name: "Studio workspace" })).toBeNull();
  });
});
