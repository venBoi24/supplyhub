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
// the tuck — that is `dock-scroll-tuck.test.tsx` — and on a page that never scrolls the bar sits at the top.

function renderNav(ui: ReactElement) {
  return render(<I18nProvider>{ui}</I18nProvider>);
}

describe("StudioBottomNav", () => {
  it("renders the seller navigation landmark", () => {
    renderNav(<StudioBottomNav />);

    expect(screen.getByRole("navigation", { name: "Studio navigation" })).toBeInTheDocument();
  });

  it("makes Overview a clickable link to the workspace and marks it current", () => {
    renderNav(<StudioBottomNav />);

    const overview = screen.getByRole("link", { name: "Overview" });
    expect(overview).toHaveAttribute("href", "/vendor");
    expect(overview).toHaveAttribute("aria-current", "page");
  });

  it("shows the four thumb destinations plus More", () => {
    renderNav(<StudioBottomNav />);

    const nav = screen.getByRole("navigation", { name: "Studio navigation" });
    for (const [name, href] of [
      ["Overview", "/vendor"],
      ["Products", "/vendor/products"],
      ["Orders", "/vendor/orders"],
      ["Settings", "/vendor/settings"],
      ["More", "/vendor/more"],
    ] as const) {
      expect(within(nav).getByRole("link", { name })).toHaveAttribute("href", href);
    }
    expect(within(nav).getAllByRole("link")).toHaveLength(5);
  });

  it("keeps secondary and onboarding-only destinations out of the bar", () => {
    renderNav(<StudioBottomNav />);

    const nav = screen.getByRole("navigation", { name: "Studio navigation" });
    // Company and shop details are onboarding steps reached from Settings, not nav entries.
    for (const name of [
      "Earnings",
      "Deliveries",
      "Company details",
      "Shop details",
      "Verification",
    ]) {
      expect(within(nav).queryByRole("link", { name })).not.toBeInTheDocument();
    }
  });

  it("does not surface buyer shopping tabs", () => {
    renderNav(<StudioBottomNav />);

    expect(screen.queryByRole("link", { name: "Cart" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Shop" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Home" })).not.toBeInTheDocument();
  });
});
