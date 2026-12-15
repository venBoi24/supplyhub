import { render, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";

// StudioBottomNav reads the current path via usePathname and its labels through the
// i18n context. I18nProvider calls next/navigation's useRouter, so stub both for
// jsdom. The provider defaults to English, matching the strings asserted below, and
// the fallback dictionary is the full English JSON so labels resolve on first render.
vi.mock("next/navigation", () => ({
  usePathname: () => "/vendor",
  useRouter: () => ({ refresh: vi.fn() }),
}));

import { StudioBottomNav } from "@/components/vendor/studio-bottom-nav";
import { I18nProvider } from "@/i18n/client";

// The bar asks the display whether motion is reduced and whether the viewport is still a phone before it
// moves; `tests/setup.ts` answers both for jsdom, at the width this file never changes. Nothing here tests
// the tuck — that is `dock-scroll-tuck.test.tsx` — on a page that never scrolls the bar sits at the top.

function renderNav(ui: ReactElement) {
  return render(<I18nProvider>{ui}</I18nProvider>);
}

describe("StudioBottomNav", () => {
  it("renders the seller navigation landmark", () => {
    renderNav(<StudioBottomNav />);

    expect(screen.getByRole("navigation", { name: "Studio sections" })).toBeInTheDocument();
  });

  it("makes Home a clickable link to the workspace and marks it current", () => {
    renderNav(<StudioBottomNav />);

    const home = screen.getByRole("link", { name: "Home" });
    expect(home).toHaveAttribute("href", "/vendor");
    expect(home).toHaveAttribute("aria-current", "page");
  });

  it("shows the four thumb destinations plus More", () => {
    renderNav(<StudioBottomNav />);

    const nav = screen.getByRole("navigation", { name: "Studio sections" });
    for (const [name, href] of [
      ["Home", "/vendor"],
      ["Products", "/vendor/products"],
      ["Orders", "/vendor/orders"],
      ["Deliveries", "/vendor/deliveries"],
      ["More", "/vendor/more"],
    ] as const) {
      expect(within(nav).getByRole("link", { name })).toHaveAttribute("href", href);
    }
    expect(within(nav).getAllByRole("link")).toHaveLength(5);
  });

  it("keeps the destinations that live in the More sheet out of the bar", () => {
    renderNav(<StudioBottomNav />);

    const nav = screen.getByRole("navigation", { name: "Studio sections" });
    for (const name of [
      "My drivers",
      "Earnings",
      "Sales receipts",
      "Settings",
      "Shop profile",
      "Company details",
      "Verification",
    ]) {
      expect(within(nav).queryByRole("link", { name })).not.toBeInTheDocument();
    }
  });

  it("does not surface buyer shopping tabs", () => {
    renderNav(<StudioBottomNav />);

    for (const name of ["Cart", "Wishlist", "Shop", "Account", "Search"]) {
      expect(screen.queryByRole("link", { name })).not.toBeInTheDocument();
    }
  });
});
