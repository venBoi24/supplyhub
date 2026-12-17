// @vitest-environment jsdom

import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// AccountNav reads the route from next/navigation and its labels from the i18n context.
// I18nProvider itself calls useRouter, so both hooks are stubbed before the import.
let pathname = "/account";

vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

import { AccountNav } from "@/components/account/account-nav";
import { I18nProvider } from "@/i18n/client";

const DESTINATIONS: [string, string][] = [
  ["Home", "/account"],
  ["Wishlist", "/account/wishlist"],
  ["Notifications", "/account/notifications"],
  ["Orders", "/account/orders"],
  ["Deliveries", "/account/deliveries"],
  ["Cart", "/cart"],
  ["Settings", "/account/settings"],
  // Public reading material, so it rides the desktop rail but never the phone bar.
  ["Legal", "/legal"],
];

function renderNav() {
  return render(
    <I18nProvider>
      <AccountNav variant="rail" />
    </I18nProvider>,
  );
}

beforeEach(() => {
  pathname = "/account";
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("AccountNav", () => {
  it("exposes all eight destinations under the account menu landmark", () => {
    renderNav();

    const nav = screen.getByRole("navigation", { name: "Account menu" });

    for (const [label, href] of DESTINATIONS) {
      expect(within(nav).getByRole("link", { name: label })).toHaveAttribute("href", href);
    }
  });

  it("has no secondary More section for the buyer destinations", () => {
    renderNav();

    const nav = screen.getByRole("navigation", { name: "Account menu" });

    // Every buyer destination is in the rail itself, so nothing hides behind a second menu.
    expect(within(nav).queryByRole("link", { name: "More" })).toBeNull();
    expect(within(nav).getAllByRole("link")).toHaveLength(DESTINATIONS.length);
  });

  it("gives the phone bar the deliveries tab as well as the rail", () => {
    render(
      <I18nProvider>
        <AccountNav variant="bottom" />
      </I18nProvider>,
    );

    const bar = screen.getByRole("navigation", { name: "Account menu" });

    // Deliveries is a bar tab of its own, so a phone reaches it without the toolbar.
    expect(within(bar).getByRole("link", { name: "Deliveries" })).toHaveAttribute(
      "href",
      "/account/deliveries",
    );
  });

  it("marks only the dashboard current on /account", () => {
    pathname = "/account";
    renderNav();

    const nav = screen.getByRole("navigation", { name: "Account menu" });

    expect(within(nav).getByRole("link", { name: "Home" })).toHaveAttribute("aria-current", "page");
    // "/account" is a prefix of every other destination, so prefix matching here would
    // light the whole rail up at once.
    for (const label of ["Orders", "Settings", "Wishlist"]) {
      expect(within(nav).getByRole("link", { name: label })).not.toHaveAttribute("aria-current");
    }
  });

  it("follows the path into a nested destination", () => {
    pathname = "/account/notifications";
    renderNav();

    const nav = screen.getByRole("navigation", { name: "Account menu" });

    expect(within(nav).getByRole("link", { name: /Notifications/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(within(nav).getByRole("link", { name: "Home" })).not.toHaveAttribute("aria-current");
  });

  it("keeps the cart current only on /cart", () => {
    pathname = "/cart";
    renderNav();

    const nav = screen.getByRole("navigation", { name: "Account menu" });

    expect(within(nav).getByRole("link", { name: "Cart" })).toHaveAttribute("aria-current", "page");
    expect(within(nav).getByRole("link", { name: "Home" })).not.toHaveAttribute("aria-current");
  });

  it.each([
    [0, null],
    [3, "3"],
    [120, "99+"],
  ] as const)("renders the unread badge for %i notifications", (count, expected) => {
    render(
      <I18nProvider>
        <AccountNav variant="rail" unreadCount={count} />
      </I18nProvider>,
    );

    const link = screen.getByRole("link", { name: /Notifications/ });

    if (expected === null) {
      expect(link).toHaveTextContent(/^Notifications$/);
    } else {
      expect(link).toHaveTextContent(expected);
    }
  });

  it("replaces the strip with a fixed six-target bar on small screens", () => {
    render(
      <I18nProvider>
        <AccountNav variant="bottom" />
      </I18nProvider>,
    );

    const nav = screen.getByRole("navigation", { name: "Account menu" });

    expect(nav.className).toContain("fixed");
    expect(nav.className).toContain("lg:hidden");
    // Alerts belong to the toolbar, so the bar keeps six comfortable targets at 320px.
    expect(
      within(nav)
        .getAllByRole("link")
        .map((link) => link.getAttribute("href")),
    ).toEqual([
      "/account",
      "/account/wishlist",
      "/account/orders",
      "/account/deliveries",
      "/cart",
      "/account/settings",
    ]);
  });

  it("marks the current bar item and keeps the desktop rail ahead of it", () => {
    pathname = "/account/orders";
    render(
      <I18nProvider>
        <AccountNav variant="bottom" />
      </I18nProvider>,
    );

    const bar = screen.getByRole("navigation", { name: "Account menu" });

    expect(within(bar).getByRole("link", { name: "Orders" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(within(bar).getByRole("link", { name: "Home" })).not.toHaveAttribute("aria-current");
  });

  it("keeps every desktop destination, including alerts with its unread count", () => {
    render(
      <I18nProvider>
        <AccountNav variant="rail" unreadCount={4} />
      </I18nProvider>,
    );

    const rail = screen.getByRole("navigation", { name: "Account menu" });

    expect(within(rail).getAllByRole("link")).toHaveLength(DESTINATIONS.length);
    expect(within(rail).getByRole("link", { name: /Notifications/ })).toHaveTextContent("4");
  });
});
