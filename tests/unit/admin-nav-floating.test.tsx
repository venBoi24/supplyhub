// @vitest-environment jsdom

import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

/**
 * The floating glass shell the admin navigation is drawn in.
 *
 * The approved design is an inset rounded panel on desktop and the same inset panel as a drawer on a
 * phone. That is carried entirely by class composition, so what a regression looks like is a lost
 * corner radius, a panel glued back to the screen edge, or a nav list that quietly changed while it
 * was being restyled. These assertions cover the shell and, just as importantly, the navigation the
 * shell was not supposed to touch.
 */

const route = vi.hoisted(() => ({ path: "/admin/vendors" }));

vi.mock("next/navigation", () => ({
  usePathname: () => route.path,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

import { ADMIN_NAV_GLASS, AdminSidebar } from "@/components/admin/admin-sidebar";
import { AdminTopNav } from "@/components/admin/admin-top-nav";
import { I18nProvider } from "@/i18n/client";

const NAV_LABELS = [
  "Dashboard",
  "Users",
  "Vendors",
  "Posts",
  "Departments",
  "Orders",
  "Delivery",
  "Payments",
  "Payouts",
  "Reports",
  "Audit log",
  "Settings",
];

function renderShell(ui: React.ReactElement) {
  return render(<I18nProvider>{ui}</I18nProvider>);
}

describe("admin desktop sidebar shell", () => {
  it("floats the panel inside the rail instead of gluing it to the edge", () => {
    const { container } = renderShell(<AdminSidebar />);

    const rail = container.querySelector("aside");
    expect(rail?.className).toContain("lg:block");
    expect(rail?.className).toContain("w-64");
    // Inset from the left/top/bottom of the layout area, with breathing room toward the content.
    expect(rail?.className).toContain("p-3");
    expect(rail?.className).toContain("pr-2");

    const panel = rail?.querySelector(":scope > div");
    expect(panel?.getAttribute("class")).toMatch(/rounded-\[24px\]/);
    expect(panel?.className).toContain("backdrop-blur-xl");
    expect(panel?.className).toContain("bg-surface/80");
    expect(panel?.className).toContain("border-border/60");
    expect(panel?.className).toContain("shadow-");
    expect(panel?.className).toContain("sticky");
    expect(panel?.className).toContain("top-3");
    expect(panel?.className).toContain("max-h-[calc(100dvh-1.5rem)]");
  });

  it("draws the layered highlight as decoration, never as content", () => {
    const { container } = renderShell(<AdminSidebar />);

    const highlight = container.querySelector("aside > div > span");
    expect(highlight?.getAttribute("aria-hidden")).toBe("true");
    expect(highlight?.getAttribute("class")).toContain("bg-[linear-gradient(152deg");
    expect(highlight?.getAttribute("class")).toContain("inset-0");
  });

  it("keeps every nav item, in order, with the marketplace link and the orange active state", () => {
    renderShell(<AdminSidebar />);

    const nav = screen.getByRole("navigation", { name: "Administration" });
    const items = within(nav)
      .getAllByRole("link")
      .map((link) => [link.textContent, link.getAttribute("href")]);

    expect(items.map(([label]) => label)).toEqual(NAV_LABELS);
    expect(items.map(([, href]) => href)).toEqual([
      "/admin",
      "/admin/users",
      "/admin/vendors",
      "/admin/posts",
      "/admin/categories",
      "/admin/orders",
      "/admin/delivery",
      "/admin/payments",
      "/admin/payouts",
      "/admin/reports",
      "/admin/audit",
      "/admin/settings",
    ]);

    const active = within(nav).getByRole("link", { name: "Vendors" });
    expect(active.getAttribute("aria-current")).toBe("page");
    expect(active.getAttribute("class")).toContain("text-accent");

    const marketplace = screen.getByRole("link", { name: "View Marketplace" });
    expect(marketplace.getAttribute("href")).toBe("/");
    expect(marketplace.getAttribute("target")).toBe("_blank");
  });
});

describe("admin mobile navigation drawer", () => {
  it("opens the same floating glass panel, inset from the screen edges", () => {
    renderShell(<AdminTopNav />);

    fireEvent.click(screen.getByRole("button", { name: "Open navigation menu" }));

    const panel = screen.getByRole("dialog");
    for (const token of ["inset-y-3", "left-3"]) {
      expect(panel.getAttribute("class")).toContain(token);
    }
    // The width is capped against the viewport, so a small phone never gets a clipped panel.
    expect(panel.getAttribute("class")).toContain("w-[min(20rem,calc(100vw-1.5rem))]");
    expect(panel.getAttribute("class")).toContain("admin-nav-sheet");
    // The desktop rail and the drawer are the same object, so the glass string is shared verbatim.
    for (const token of ADMIN_NAV_GLASS.split(" ")) {
      expect(panel.getAttribute("class")).toContain(token);
    }

    expect(within(panel).getAllByRole("link")).toHaveLength(NAV_LABELS.length + 1);
  });

  it("scrolls the list inside the frame so no destination hides under the close control", () => {
    renderShell(<AdminTopNav />);

    fireEvent.click(screen.getByRole("button", { name: "Open navigation menu" }));

    const panel = screen.getByRole("dialog");
    // The panel itself is clipped rather than scrolling, so on a short screen the glass frame, its
    // rounded corners and the close control stay put while the list moves inside them.
    expect(panel.getAttribute("class")).toContain("overflow-hidden");
    const scroller = panel.querySelector(":scope > div");
    expect(scroller?.getAttribute("class")).toContain("overflow-y-auto");
    // pt-9 is exactly the height of the corner close control, so the first row clears its tap target.
    expect(scroller?.getAttribute("class")).toContain("pt-9");
    expect(scroller?.querySelector("nav")).not.toBeNull();
    expect(within(panel).getByRole("button", { name: "Close menu" })).not.toBeNull();
  });

  it("closes when a destination is chosen", () => {
    renderShell(<AdminTopNav />);

    fireEvent.click(screen.getByRole("button", { name: "Open navigation menu" }));
    fireEvent.click(screen.getByRole("link", { name: "Orders" }));

    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
