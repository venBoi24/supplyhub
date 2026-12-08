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
import { AdminHeader } from "@/components/admin/admin-header";
import { AdminBottomNav } from "@/components/admin/admin-bottom-nav";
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

/**
 * The mobile chrome: a floating glass top bar that keeps the wordmark legible beside its controls, and
 * a floating glass bottom bar that carries the primary destinations with a More cell opening the same
 * sheet. Desktop is asserted here too, because the whole point of the split is that the desktop row and
 * rail keep the geometry they had before these bars existed.
 */
describe("admin mobile top bar", () => {
  const header = () =>
    renderShell(<AdminHeader adminName="Collins Okoth" adminEmail="admin@example.test" />);

  it("keeps the SupplyHub wordmark and the brand mark in the row", () => {
    header();

    const brand = screen.getByRole("link", { name: /SupplyHub/ });
    expect(brand.getAttribute("href")).toBe("/admin");
    expect(brand).toHaveTextContent("SupplyHub");
    expect(brand).toHaveTextContent("S");
  });

  it("draws the floating panel behind the controls as decoration, never around them", () => {
    const { container } = header();

    const panel = container.querySelector("header > div");
    expect(panel?.getAttribute("class")).toContain("rounded-[24px]");

    const glass = panel?.querySelector(":scope > span");
    expect(glass?.getAttribute("aria-hidden")).toBe("true");
    expect(glass?.getAttribute("class")).toContain("lg:hidden");
    expect(glass?.getAttribute("class")).toContain("pointer-events-none");
    // The identical glass string as the rail, so the top bar cannot drift from the navigation surface.
    for (const token of ADMIN_NAV_GLASS.split(" ")) {
      expect(glass?.getAttribute("class")).toContain(token);
    }
    // The highlight is a layer inside that surface, not a second class list merged onto it — merging
    // them is what silently dropped the panel's own radius and its drop shadow.
    expect(glass?.getAttribute("class")).toContain("shadow-[0_22px_60px_-34px");
    expect(glass?.querySelector("span")?.getAttribute("class")).toContain(
      "bg-[linear-gradient(152deg",
    );
  });

  it("leaves the desktop header row exactly as it was", () => {
    const { container } = header();

    const rail = container.querySelector("header");
    expect(rail?.getAttribute("class")).toContain("lg:border-b");
    expect(rail?.getAttribute("class")).toContain("lg:bg-surface/80");
    expect(rail?.getAttribute("class")).toContain("lg:backdrop-blur");

    const panel = container.querySelector("header > div");
    expect(panel?.getAttribute("class")).toContain("lg:px-8");
    expect(panel?.getAttribute("class")).toContain("lg:py-3");
    expect(panel?.getAttribute("class")).toContain("lg:gap-3");
  });

  it("fits the existing controls without dropping any of them", () => {
    header();

    expect(screen.getByRole("button", { name: "Open navigation menu" })).not.toBeNull();
    // The trigger and sign out are both 44px icon targets on a phone, and neither reaches desktop.
    const trigger = screen.getByRole("button", { name: "Open navigation menu" });
    expect(trigger.getAttribute("class")).toContain("lg:hidden");

    const search = screen.getByRole("searchbox", { name: "Search" });
    expect(search.getAttribute("name")).toBe("q");
    expect(search.closest("form")?.getAttribute("action")).toBe("/admin/products");
    // Full-width row of its own below lg, back to sharing the line at md and up.
    expect(search.closest("form")?.getAttribute("class")).toContain("order-3 w-full");
    expect(search.closest("form")?.getAttribute("class")).toContain("md:flex-1");

    expect(screen.getByRole("link", { name: "Audit log" })).not.toBeNull();
    expect(screen.getByRole("button", { name: "Choose language" })).not.toBeNull();
    expect(screen.getByRole("button", { name: "Sign out" })).not.toBeNull();
  });

  it("keeps sign out a real form post with a 44px mobile target", () => {
    const { container } = header();

    const form = container.querySelector("form[action='/api/auth/sign-out']");
    expect(form?.getAttribute("method")).toBe("post");
    expect(form?.querySelector("input[name='next']")?.getAttribute("value")).toBe("/");

    const button = screen.getByRole("button", { name: "Sign out" });
    expect(button.getAttribute("class")).toContain("size-11");
    expect(button.getAttribute("class")).toContain("lg:text-sm");
    // `text-[0]` is not a length Tailwind recognises, so it compiled to nothing and the words
    // "Sign out" were measured running past the edge of the panel. A real 0px is the same intent.
    expect(button.getAttribute("class")).toContain("text-[0px]");
  });

  it("keeps the phone row to one line by spending less on the brand, not on the controls", () => {
    const { container } = header();

    const brand = screen.getByRole("link", { name: /SupplyHub/ });
    // Every object on the line has a floor it cannot go under — 44px targets, the wordmark has to stay
    // readable — so the only thing left to trim is the brand's own desktop dimensions.
    expect(brand.getAttribute("class")).toContain("shrink-0");
    const mark = brand.querySelector("span");
    expect(mark?.getAttribute("class")).toContain("size-8");
    expect(mark?.getAttribute("class")).toContain("lg:size-9");
    expect(mark?.nextElementSibling?.getAttribute("class")).toContain("text-[1.05rem]");
    expect(mark?.nextElementSibling?.getAttribute("class")).toContain("lg:text-[1.2rem]");

    const cluster = container.querySelector("header > div > div:last-child");
    expect(cluster?.getAttribute("class")).toContain("gap-1");
    expect(cluster?.getAttribute("class")).toContain("lg:gap-2");
    // Nothing here may be hidden on a phone; the row is allowed to wrap, never to lose a control.
    expect(cluster?.getAttribute("class")).not.toContain("hidden lg:");
  });
});

describe("admin mobile bottom bar", () => {
  const dock = () => renderShell(<AdminBottomNav />);

  function panelOf(container: HTMLElement) {
    return container.querySelector<HTMLElement>("nav > div");
  }

  it("floats in the same glass, inset and safe-area aware, below lg only", () => {
    route.path = "/admin";
    const { container } = dock();

    const nav = container.querySelector("nav");
    expect(nav?.getAttribute("aria-label")).toBe("Administration");
    expect(nav?.getAttribute("class")).toContain("fixed");
    expect(nav?.getAttribute("class")).toContain("inset-x-3");
    expect(nav?.getAttribute("class")).toContain("lg:hidden");
    // Lifted past the home-indicator band rather than under it.
    expect(nav?.getAttribute("class")).toContain(
      "bottom-[calc(0.75rem+env(safe-area-inset-bottom))]",
    );

    const panel = panelOf(container);
    expect(panel?.getAttribute("class")).toContain("rounded-[24px]");
    expect(panel?.getAttribute("class")).toContain("admin-bar-in");
    // A dock, not a strip: on a tablet-width preview the five cells stay a hand-width bar in the middle
    // of the screen instead of stretching 150px apart.
    expect(panel?.getAttribute("class")).toContain("max-w-[30rem]");

    const glass = panel?.querySelector(":scope > span");
    expect(glass?.getAttribute("aria-hidden")).toBe("true");
    for (const token of ADMIN_NAV_GLASS.split(" ")) {
      expect(glass?.getAttribute("class")).toContain(token);
    }
    expect(glass?.getAttribute("class")).toContain("shadow-[0_22px_60px_-34px");
    expect(glass?.querySelector("span")?.getAttribute("class")).toContain(
      "bg-[linear-gradient(152deg",
    );
  });

  it("divides the bar into five equal cells, each a 44px target", () => {
    route.path = "/admin";
    const { container } = dock();

    // The pill's travel is measured in cell widths, so the cells have to be exact fractions of the
    // row: no padding on the panel, no gap between the cells, and every cell the same flex basis.
    const panel = panelOf(container);
    expect(panel?.getAttribute("class")).not.toMatch(/(^|\s)px-/);
    expect(panel?.getAttribute("class")).not.toMatch(/(^|\s)gap-/);

    const nav = screen.getByRole("navigation", { name: "Administration" });
    const cells = [
      ...within(nav).getAllByRole("link"),
      within(nav).getByRole("button", { name: "More" }),
    ];
    expect(cells).toHaveLength(5);
    for (const cell of cells) {
      expect(cell.getAttribute("class")).toContain("flex-1");
      expect(cell.getAttribute("class")).toContain("h-11");
    }
  });

  it("carries the four primary destinations plus More, in the approved order", () => {
    route.path = "/admin";
    dock();

    const nav = screen.getByRole("navigation", { name: "Administration" });
    const links = within(nav)
      .getAllByRole("link")
      .map((link) => [link.textContent, link.getAttribute("href")]);

    expect(links.map(([label]) => label)).toEqual(["Dashboard", "Vendors", "Users", "Orders"]);
    expect(links.map(([, href]) => href)).toEqual([
      "/admin",
      "/admin/vendors",
      "/admin/users",
      "/admin/orders",
    ]);

    const more = within(nav).getByRole("button", { name: "More" });
    expect(more.getAttribute("aria-haspopup")).toBe("dialog");
    expect(more.getAttribute("aria-expanded")).toBe("false");
  });

  it("slides one capsule to the selected cell, by arithmetic rather than by measurement", () => {
    route.path = "/admin/users";
    const { container } = dock();

    const panel = panelOf(container);
    expect(panel?.style.getPropertyValue("--admin-dock-index")).toBe("2");

    const band = panel?.querySelector(".admin-dock-band");
    expect(band?.getAttribute("aria-hidden")).toBe("true");
    expect(band?.getAttribute("class")).toContain("pointer-events-none");
    // One travelling element, never five that swap.
    expect(panel?.querySelectorAll(".admin-dock-indicator")).toHaveLength(1);

    const indicator = panel?.querySelector(".admin-dock-indicator") as HTMLElement | null;
    // A cell is a fifth of the row, and the pill is a cell, so `translateX(index * 100%)` lands on the
    // right centre for any number of cells. Both halves of that equality are asserted here.
    expect(indicator?.style.width).toBe("20%");
    expect(indicator?.getAttribute("class")).toContain("h-7");
  });

  it("follows navigation, and always answers with a cell that exists", () => {
    const expected: Record<string, string> = {
      "/admin": "0",
      "/admin/vendors": "1",
      "/admin/vendors/vendor_1": "1",
      "/admin/users": "2",
      "/admin/orders": "3",
      "/admin/orders/order_1": "3",
      "/admin/payments": "4",
      "/admin/settings": "4",
      "/admin/more": "4",
    };

    for (const [path, index] of Object.entries(expected)) {
      route.path = path;
      const { container } = dock();
      const panel = panelOf(container) as HTMLElement;
      expect(panel.style.getPropertyValue("--admin-dock-index"), path).toBe(index);
      container.remove();
    }
  });

  it("names only the cell it is standing in", () => {
    route.path = "/admin/vendors";
    dock();

    const labels = Array.from(document.querySelectorAll(".admin-dock-label"));
    expect(labels).toHaveLength(5);
    const shown = labels.filter((label) => label.getAttribute("data-active") === "true");
    expect(shown.map((label) => label.textContent)).toEqual(["Vendors"]);
    // Inactive names stay in the accessibility tree; only the paint is withheld.
    expect(labels.map((label) => label.textContent)).toEqual([
      "Dashboard",
      "Vendors",
      "Users",
      "Orders",
      "More",
    ]);
  });

  it("marks the active destination orange and the bar honest about where it is", () => {
    route.path = "/admin/vendors";
    dock();

    const active = screen.getByRole("link", { name: "Vendors" });
    expect(active.getAttribute("aria-current")).toBe("page");
    expect(active.getAttribute("class")).toContain("text-accent");
    expect(screen.getByRole("link", { name: "Dashboard" }).getAttribute("class")).not.toContain(
      "text-accent",
    );
    expect(screen.getByRole("button", { name: "More" }).getAttribute("class")).not.toContain(
      "text-accent",
    );
  });

  it("reads as active for a section that lives in the sheet, not on the bar", () => {
    route.path = "/admin/payments";
    const { container } = dock();

    const more = screen.getByRole("button", { name: "More" });
    expect(more.getAttribute("class")).toContain("text-accent");
    expect(more.querySelector(".admin-dock-label")?.getAttribute("data-active")).toBe("true");
    expect(container.querySelectorAll("nav a[aria-current='page']")).toHaveLength(0);
  });

  it("opens the existing glass sheet with every remaining destination", () => {
    route.path = "/admin";
    dock();

    fireEvent.click(screen.getByRole("button", { name: "More" }));

    const panel = screen.getByRole("dialog");
    for (const token of ADMIN_NAV_GLASS.split(" ")) {
      expect(panel.getAttribute("class")).toContain(token);
    }
    expect(panel.getAttribute("class")).toContain("inset-y-3");
    expect(within(panel).getAllByRole("link")).toHaveLength(NAV_LABELS.length + 1);
    expect(
      within(panel)
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual([...NAV_LABELS, "View Marketplace"]);
    expect(within(panel).getByRole("link", { name: "View Marketplace" }).getAttribute("href")).toBe(
      "/",
    );
  });

  it("closes the sheet when a destination is chosen", () => {
    route.path = "/admin";
    dock();

    fireEvent.click(screen.getByRole("button", { name: "More" }));
    fireEvent.click(screen.getByRole("link", { name: "Reports" }));

    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
