// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

/**
 * The one mobile navigation system, checked across all four roles.
 *
 * Buyer, buyer account, seller, courier and administrator each bring their own destinations and their own
 * desktop row, but below `lg` they are all painted by the same two things: the floating panel constants in
 * `src/components/mobile/mobile-chrome.tsx` and the ink flip that panel's marker performs in `globals.css`.
 * So this suite asks three questions of every role. Does its top bar scroll away while its bottom bar stays
 * pinned? Does it still carry the controls and destinations it carried before, and none from another role?
 * And does the shared language actually reach it, rather than a local copy that can drift?
 *
 * The admin bars have their own suite (`admin-nav-floating.test.tsx`), which is where its logo rule and
 * travelling pill are asserted; the admin appears here only where the question is whether another role can
 * reach it.
 */

const route = vi.hoisted(() => ({ path: "/" }));
const actor = vi.hoisted(() => ({ value: null as unknown }));

vi.mock("next/navigation", () => ({
  usePathname: () => route.path,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("@/i18n/server", async () => {
  const { defaultTranslator } = await import("@/i18n/dictionary");
  return { getServerI18n: async () => ({ t: defaultTranslator, locale: "en" }) };
});
vi.mock("@/server/auth/session", () => ({
  getSessionActor: async () => actor.value,
}));
vi.mock("@/features/catalog/queries", () => ({
  listCategorySummaries: async () => [],
  listVendorSummaries: async () => [],
}));
vi.mock("@/features/cart/service", () => ({ getCartItemCount: async () => 0 }));
vi.mock("@/features/identity/actions", () => ({ signOutAction: vi.fn() }));
// The desktop workspace header is an async Server Component that reads the profile and inbox; this
// suite renders shells in jsdom and checks the bars, so the header slot stays empty.
vi.mock("@/components/delivery/courier-workspace-header", () => ({
  CourierWorkspaceHeader: () => null,
  CourierWorkspaceHeaderSkeleton: () => null,
}));
vi.mock("@/components/delivery/courier-sidebar-status", () => ({
  CourierSidebarStatus: () => null,
}));
// Both are async Server Components that read the session and the inbox; the chrome suite only needs to
// know the bell sits in the header slot.
vi.mock("@/components/vendor/studio-notifications", () => ({
  StudioNotificationsMenu: () => <span data-studio-bell={true} />,
  StudioNotificationsMenuSkeleton: () => null,
}));
vi.mock("@/components/vendor/studio-workspace-header", () => ({
  StudioWorkspaceHeader: () => null,
  StudioWorkspaceHeaderSkeleton: () => null,
}));
vi.mock("@/components/storefront/notifications-bell", () => ({ NotificationsBell: () => null }));
vi.mock("@/components/storefront/account-menu", () => ({ AccountMenu: () => null }));
vi.mock("@/components/storefront/cart-link", () => ({ CartLink: () => null }));
vi.mock("@/components/storefront/department-menu", () => ({ DepartmentMenu: () => null }));
vi.mock("@/components/storefront/announcement-bar", () => ({ AnnouncementBar: () => null }));
// An async Server Component, which react-dom cannot await inside a client tree; the chrome suite only
// needs to know the badge sits in the row.
vi.mock("@/components/vendors/vendor-status-badge", () => ({
  VendorStatusBadge: ({ status }: { status: string }) => <span>{status}</span>,
}));

import DeliveryRoleLayout from "@/app/(courier)/courier/layout";
import { AccountNav } from "@/components/account/account-nav";
import { CourierApplicationShell } from "@/components/delivery/courier-application-shell";
import { CourierBottomNav } from "@/components/delivery/courier-bottom-nav";
import { CourierWorkspaceShell } from "@/components/delivery/courier-workspace-shell";
import { BottomNavView } from "@/components/storefront/bottom-nav-view";
import { SiteHeaderSkeleton } from "@/components/storefront/skeletons";
import { SiteHeader } from "@/components/storefront/site-header";
import { StudioBottomNav } from "@/components/vendor/studio-bottom-nav";
import { StudioShell } from "@/components/vendor/studio-shell";
import { UserRole } from "@/generated/prisma/enums";
import { I18nProvider } from "@/i18n/client";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

// Every dock now asks the display whether motion is reduced and whether the viewport is still a phone
// before it moves. `tests/setup.ts` answers both from the document jsdom actually has — here a 1024px
// window, which is desktop, so no bar tucks and the shared chrome can be read off it as it stands. The
// rule itself is `dock-scroll-tuck.test.tsx`.

const globals = read("src/app/globals.css");
const rootLayout = read("src/app/layout.tsx");
const authLayout = read("src/app/(auth)/layout.tsx");
const authFrame = read("src/components/auth/auth-frame.tsx");

/** Every shell that is supposed to be painted by the shared module. */
const sharedConsumers: Record<string, string> = {
  storefrontHeader: read("src/components/storefront/site-header.tsx"),
  storefrontSkeleton: read("src/components/storefront/skeletons.tsx"),
  storefrontDock: read("src/components/storefront/bottom-nav-view.tsx"),
  accountDock: read("src/components/account/account-nav.tsx"),
  studioShell: read("src/components/vendor/studio-shell.tsx"),
  studioDock: read("src/components/vendor/studio-bottom-nav.tsx"),
  courierShell: read("src/components/delivery/courier-workspace-shell.tsx"),
  courierApplicationShell: read("src/components/delivery/courier-application-shell.tsx"),
  courierCompanyShell: read("src/app/(courier)/courier/layout.tsx"),
  courierDock: read("src/components/delivery/courier-bottom-nav.tsx"),
  adminHeader: read("src/components/admin/admin-header.tsx"),
  adminDock: read("src/components/admin/admin-bottom-nav.tsx"),
};

async function renderServer(ui: Promise<React.ReactElement>) {
  await act(async () => {
    render(<I18nProvider>{await ui}</I18nProvider>);
  });
}

function renderClient(ui: React.ReactElement) {
  return render(<I18nProvider>{ui}</I18nProvider>);
}

/** The declarations of the first rule whose selector is exactly this one. */
function ruleBody(selector: string) {
  const start = globals.indexOf(`${selector} {`);
  expect(start, selector).toBeGreaterThan(-1);
  const open = start + selector.length + 1;
  return globals.slice(open + 1, globals.indexOf("}", open));
}

/** Whether the rule that holds this selector only applies below `lg`. */
function isMobileScoped(selector: string): boolean {
  const start = globals.indexOf(`${selector} {`);
  return globals.slice(globals.lastIndexOf("@media", start), start).includes("width < 64rem");
}

/** Every link a dock exposes, in DOM order. */
function dockHrefs(dock: Element | null): string[] {
  return [...(dock?.querySelectorAll("a[href]") ?? [])].map(
    (link) => link.getAttribute("href") ?? "null",
  );
}

function findDock(name: string): HTMLElement {
  const dock = document.querySelector(`[data-mobile-dock="${name}"]`);
  expect(dock, `the ${name} dock`).not.toBeNull();
  return dock as HTMLElement;
}

describe("the shared mobile chrome", () => {
  it("paints every role's bars from one module rather than five copies", () => {
    for (const [name, source] of Object.entries(sharedConsumers)) {
      expect(source, `${name} imports the shared chrome`).toContain(
        "@/components/mobile/mobile-chrome",
      );
      // A bar glued to the screen edges is the old shape, and the one most likely to come back.
      expect(source, `${name} keeps no full-bleed bar`).not.toMatch(/fixed inset-x-0 bottom-0/);
      // No role may pick its own corner radius; the panel decides it once.
      expect(source, `${name} keeps no local radius`).not.toMatch(/rounded-\[(?!22px)\d{2,}px\]/);
    }
  });

  it("flips the ink inside the panel, and only where the panel is painted", () => {
    const body = ruleBody(".mobile-chrome-panel");

    // The controls keep their own classes, so the only thing that makes them legible on navy is the
    // tokens the panel hands down.
    expect(body).toContain("--muted-foreground:");
    expect(body).toContain("--surface-muted:");
    expect(body).toContain("--foreground: var(--primary-foreground)");
    expect(body).toContain("color: var(--primary-foreground)");
    expect(isMobileScoped(".mobile-chrome-panel")).toBe(true);

    // `--surface` and `--border` are deliberately untouched so a light field can sit on the navy bar.
    expect(body).not.toContain("--surface:");
    expect(body).not.toContain("--border:");
  });

  it("clears the dock's height once, for every shell that has one", () => {
    // One rule, one number: the dock is 4.5rem and keeps 0.75rem off the bottom edge.
    const reservations = [...globals.matchAll(/padding-bottom:\s*calc\(([\d.]+)rem/g)].map(
      (match) => Number(match[1]),
    );
    expect(reservations.length).toBeGreaterThan(0);
    expect(reservations.every((rem) => rem === 5.25)).toBe(true);
    expect(globals).toContain("calc(5.25rem + env(safe-area-inset-bottom))");

    for (const name of [
      ".bottom-nav-clearance",
      ".account-bar-clearance",
      ".studio-bottom-nav-clearance",
      ".courier-bottom-nav-clearance",
    ]) {
      expect(globals, name).toContain(name);
    }

    for (const [name, source] of [
      ["storefront", read("src/app/(storefront)/layout.tsx")],
      ["account", read("src/app/(storefront)/account/layout.tsx")],
      ["studio", sharedConsumers.studioShell],
      ["courier", sharedConsumers.courierShell],
      ["courier company", sharedConsumers.courierCompanyShell],
      ["admin", read("src/app/admin/layout.tsx")],
    ] as const) {
      expect(source, name).toMatch(/\.(?:\w+-)*(?:bottom-nav|bar)-clearance|"[^"]*clearance/);
    }
  });

  it("lifts every text field to 16px below lg, search included", () => {
    const selector = ".mobile-fields :is(input, select, textarea)";
    expect(ruleBody(selector)).toContain("font-size: 1rem");
    expect(isMobileScoped(selector)).toBe(true);

    expect(authFrame).toContain("mobile-fields");
    expect(sharedConsumers.adminHeader).toContain("mobile-fields");
    expect(read("src/components/storefront/search-autocomplete.tsx")).toContain("mobile-fields");
    expect(read("src/components/storefront/search-form.tsx")).toContain("mobile-fields");

    // The three registration flows the brief counts as mobile screens: the buyer's sign-up renders
    // inside `auth-frame`, the courier's own pages hang off the courier shell, the seller's account
    // page has its own registration frame, and the seller's onboarding steps carry the hook on the
    // card that holds their fields.
    const registrationShells = [
      ["auth frame (buyer, seller and courier sign-up and every login)", authFrame],
      ["courier shell (workspace and registration)", sharedConsumers.courierShell],
      ["courier application shell (unapproved steps)", sharedConsumers.courierApplicationShell],
      ["seller account step", read("src/app/(vendor-register)/vendor/register/layout.tsx")],
      ["seller company step", read("src/app/(studio)/vendor/onboarding/company/page.tsx")],
      ["seller shop step", read("src/app/(studio)/vendor/onboarding/shop/page.tsx")],
      ["seller capture pages", read("src/components/vendor/verification-capture-step.tsx")],
      ["seller summary", read("src/components/vendor/verification-summary.tsx")],
      // The 16px rule is global, so the surfaces a person types into after registration are covered
      // by their own shell rather than page by page.
      ["studio shell (products, settings, orders)", sharedConsumers.studioShell],
      ["admin shell (vendor and shipment filters)", read("src/app/admin/layout.tsx")],
      ["storefront shell (checkout, addresses, account)", read("src/app/(storefront)/layout.tsx")],
    ] as const;

    for (const [name, source] of registrationShells) {
      expect(source, `${name} lets a field stay under 16px`).toContain("mobile-fields");
    }
  });

  it("never disables the shopper's own zoom", () => {
    // Next writes `width=device-width, initial-scale=1` unless the app overrides it, so the invariant
    // worth pinning is that nothing in the viewport export takes pinch-zoom away.
    expect(rootLayout).toContain("export const viewport");
    expect(rootLayout).not.toMatch(/maximumScale|userScalable|user-scalable|shrinkToFit/i);
  });
});

describe("the buyer's bars", () => {
  async function buyerHeader() {
    route.path = "/";
    actor.value = null;
    await renderServer(Promise.resolve(SiteHeader()));
  }

  it("floats the header in the flow and gives the sticky row back at lg", async () => {
    await buyerHeader();

    const header = document.querySelector("header")?.className ?? "";
    expect(header).not.toMatch(/(^|\s)(sticky|fixed)(\s|$)/);
    expect(header).toMatch(/\slg:sticky\b/);
    expect(header).toMatch(/(^|\s)relative(\s|$)/);

    const panel = document.querySelector(".mobile-chrome-panel");
    const classes = panel?.className ?? "";
    expect(panel).not.toBeNull();
    const radius = classes.match(/rounded-\[(\d+(?:\.\d+)?)px\]/)?.[1];
    expect(Number(radius)).toBeGreaterThanOrEqual(20);
    expect(Number(radius)).toBeLessThanOrEqual(26);
    expect(classes).toContain("bg-primary/80");
    expect(classes).toContain("backdrop-blur-md");
    expect(classes).toMatch(/border border-primary-foreground\/\d+/);
    expect(classes).toMatch(/shadow-\[/);
    for (const reset of ["lg:rounded-none", "lg:border-0", "lg:bg-transparent", "lg:shadow-none"]) {
      expect(classes, reset).toContain(reset);
    }
    // …and the desktop row gets back exactly the surface it had before the panel existed.
    expect(header).toMatch(/\slg:border-b\b/);
    expect(header).toMatch(/\slg:bg-background\/90\b/);

    // The air around the panel is what makes it read as a separate object, and it comes from the
    // wrapper so the panel keeps the container width the desktop row uses.
    const wrapper = panel?.parentElement;
    expect(wrapper?.className).toMatch(/(^|\s)px-3(\s|$)/);
    expect(wrapper?.className).toMatch(/(^|\s)pt-3(\s|$)/);
    expect(wrapper?.className).toContain("lg:p-0");
  });

  it("keeps every header control the storefront had", async () => {
    await buyerHeader();

    expect(screen.getByRole("link", { name: "SupplyHub home" })).not.toBeNull();
    expect(screen.getByRole("link", { name: "Search the catalog" })).not.toBeNull();
    expect(screen.getByRole("button", { name: /open navigation menu/i })).not.toBeNull();
    expect(screen.getByRole("link", { name: "Studios" })).not.toBeNull();

    // Queried first: the drawer is modal, and Radix hides the rest of the document from the
    // accessibility tree while it is open.
    fireEvent.click(screen.getByRole("button", { name: /open navigation menu/i }));
    expect(screen.getByRole("dialog")).not.toBeNull();
  });

  it("paints the skeleton with the same panel so the header cannot resize when data lands", () => {
    renderClient(<SiteHeaderSkeleton />);

    const panel = document.querySelector(".mobile-chrome-panel");
    expect(panel).not.toBeNull();
    expect(panel?.className).toContain("mobile-chrome-panel");
    // The wrapper that reserves the row's height is the flow element, so nothing pins it.
    const shell = panel?.parentElement?.parentElement;
    expect(shell?.className).not.toMatch(/(^|\s)(sticky|fixed)(\s|$)/);
    expect(shell?.className).toContain("lg:sticky");
  });

  it("pins the buyer dock and keeps it out of every other role's routes", () => {
    route.path = "/";
    renderClient(
      <BottomNavView cartCount={2} accountHref="/account" accountLabel="Account" signedIn />,
    );

    const dock = findDock("storefront");
    expect(dock.getAttribute("class")).toContain("fixed");
    expect(dock.getAttribute("class")).toContain("inset-x-3");
    expect(dock.getAttribute("class")).toContain("lg:hidden");
    expect(dock.getAttribute("aria-label")).toBe("Quick navigation");
    expect(dock.querySelector("div")?.getAttribute("class")).toContain("mobile-chrome-panel");

    const hrefs = dockHrefs(dock);
    expect(hrefs).toEqual(["/", "/vendors", "/cart", "/account"]);
    expect(hrefs.filter((href) => href.startsWith("/admin"))).toEqual([]);
    expect(hrefs.filter((href) => href.startsWith("/vendor/"))).toEqual([]);
    expect(hrefs.filter((href) => href.startsWith("/courier"))).toEqual([]);

    expect(dock.querySelector('a[href="/cart"]')?.textContent).toContain("2");
  });

  it("gives the account shell its own places and no marketplace bar", () => {
    route.path = "/account";
    renderClient(<AccountNav variant="bottom" unreadCount={3} />);

    const dock = findDock("account");
    expect(dock.getAttribute("class")).toContain("lg:hidden");
    expect(dockHrefs(dock)).toEqual([
      "/account",
      "/account/wishlist",
      "/account/orders",
      "/cart",
      "/account/settings",
    ]);

    // Alerts live in the account top bar, so they cannot become a sixth dock cell.
    expect(dockHrefs(dock).filter((href) => href.includes("notifications"))).toEqual([]);
    const active = dock.querySelector('a[href="/account"]');
    expect(active?.getAttribute("aria-current")).toBe("page");
  });
});

describe("the seller's bars", () => {
  const shop = { name: "Kiln & Co", slug: "kiln", monogram: "K", email: "kiln@example.test" };
  const openShop = {
    state: "open",
    labelKey: "studio.shopState.open",
    bodyKey: "studio.shopStateBody.open",
    href: null,
    tone: "success",
  } as const;

  async function studioShell(path: string) {
    route.path = path;
    await renderServer(
      Promise.resolve(
        StudioShell({
          shop,
          shopStatus: openShop,
          canTrade: true,
          children: <div />,
        }),
      ),
    );
  }

  it("gives the phone a header and a dock, and keeps the rail off them", async () => {
    await studioShell("/vendor");

    const header = document.querySelector('[data-studio-chrome="mobile-header"]');
    expect(header, "the seller's phone header").not.toBeNull();
    expect(header?.getAttribute("class")).toContain("lg:hidden");
    expect(header?.textContent).toContain("Kiln & Co");
    // The bell is a header control on every width, never a card in the dashboard body.
    expect(header?.querySelector("[data-studio-bell]")).not.toBeNull();

    const dock = findDock("studio");
    expect(dock.getAttribute("class")).toContain("lg:hidden");
    // A bar that only exists to be tapped has no business being printed on a seller's receipt.
    expect(dock.getAttribute("data-print-hide")).toBe("true");

    // The rail is in the document at every width and switches itself on at `lg`, so nothing about the
    // dock depends on a second copy of the navigation.
    const rail = document.querySelector('[data-studio-chrome="rail"]');
    expect(rail?.getAttribute("class")).toContain("lg:block");
    expect(rail?.getAttribute("class")).toContain("lg:sticky");
  });

  it("offers the desktop rail every destination and every exit", async () => {
    await studioShell("/vendor");

    const hrefs = dockHrefs(document.querySelector('[data-studio-chrome="rail"]'));
    for (const href of [
      "/vendor",
      "/vendor/products",
      "/vendor/orders",
      "/vendor/deliveries",
      "/vendor/couriers",
      "/vendor/earnings",
      "/vendor/receipts",
      "/vendor/settings",
      "/vendor/shop",
      "/vendors/kiln",
    ]) {
      expect(hrefs, `the rail reaches ${href}`).toContain(href);
    }
    expect(hrefs.filter((href) => href.startsWith("/admin"))).toEqual([]);
    expect(hrefs.filter((href) => href.startsWith("/courier"))).toEqual([]);
  });

  it("pins the seller dock to the four working destinations plus More", () => {
    route.path = "/vendor/products";
    renderClient(<StudioBottomNav />);

    const dock = findDock("studio");
    expect(dock.getAttribute("class")).toContain("fixed");
    expect(dock.getAttribute("class")).toContain("lg:hidden");

    const hrefs = dockHrefs(dock);
    expect(hrefs).toEqual([
      "/vendor",
      "/vendor/products",
      "/vendor/orders",
      "/vendor/deliveries",
      "/vendor/more",
    ]);
    expect(hrefs.filter((href) => href.startsWith("/admin"))).toEqual([]);
    expect(hrefs.filter((href) => href.startsWith("/courier"))).toEqual([]);
    expect(hrefs.filter((href) => href.startsWith("/account"))).toEqual([]);

    expect(dock.querySelector('a[href="/vendor/products"]')?.getAttribute("aria-current")).toBe(
      "page",
    );
  });
});

describe("the courier's bars", () => {
  async function companyShell() {
    route.path = "/courier/company";
    actor.value = {
      id: "u1",
      name: "Ada Otieno",
      email: "ada@example.test",
      role: UserRole.DELIVERY_COMPANY,
    };
    await renderServer(Promise.resolve(DeliveryRoleLayout({ children: <div /> })));
  }

  async function workspaceShell(path = "/courier") {
    route.path = path;
    actor.value = {
      id: "u1",
      name: "Ada Otieno",
      email: "ada@example.test",
      role: UserRole.COURIER,
    };
    await renderServer(
      Promise.resolve(
        CourierWorkspaceShell({
          actor: { id: "u1", name: "Ada Otieno", email: "ada@example.test" },
          children: <div />,
        }),
      ),
    );
  }

  it("keeps the company console row on the shared chrome", async () => {
    await companyShell();

    const header = document.querySelector("header")?.className ?? "";
    expect(header).not.toMatch(/(^|\s)(sticky|fixed)(\s|$)/);
    expect(header).toContain("lg:sticky");
    expect(header).toContain("lg:bg-surface");

    const panel = document.querySelector(".mobile-chrome-panel");
    expect(panel).not.toBeNull();
    expect(panel?.className).toContain("bg-primary/80");
    expect(screen.getByRole("link", { name: "SupplyHub home" })).not.toBeNull();
    expect(screen.getByRole("button", { name: "Sign out" })).not.toBeNull();
    expect(screen.getByRole("button", { name: "Choose language" })).not.toBeNull();

    // The desktop strip is still mounted — it is hidden below `lg`, not removed, so the tablet/desktop
    // destination list is the same component it always was.
    expect(document.querySelectorAll('nav[aria-label="Delivery navigation"]')).toHaveLength(2);
    expect(document.querySelector("main")?.className).toContain("courier-bottom-nav-clearance");
  });

  it("frames the approved courier workspace with a nine-item sidebar, mobile header and a five-cell dock", async () => {
    await workspaceShell("/courier");

    const panel = document.querySelector(".mobile-chrome-panel");
    expect(panel).not.toBeNull();
    expect(panel?.className).toContain("bg-primary/80");
    const header = document.querySelector("header") as HTMLElement;
    expect(within(header).getByRole("link", { name: "SupplyHub home" })).not.toBeNull();
    expect(within(header).getByRole("button", { name: "Sign out" })).not.toBeNull();
    expect(within(header).getByRole("button", { name: "Choose language" })).not.toBeNull();

    // Desktop lists all nine destinations; the phone dock keeps the approved five below `lg`.
    const sidebar = document.querySelector("aside nav");
    expect(sidebar).not.toBeNull();
    expect(dockHrefs(sidebar)).toEqual([
      "/courier",
      "/courier/offers",
      "/courier/deliveries",
      "/courier/map",
      "/courier/earnings",
      "/courier/performance",
      "/courier/reviews",
      "/courier/notifications",
      "/courier/settings",
    ]);
    expect(document.querySelectorAll('nav[aria-label="Delivery navigation"]')).toHaveLength(2);
    expect(document.querySelector("main")?.className).toContain("courier-bottom-nav-clearance");
    expect(document.querySelector("main")?.className).toContain("mobile-fields");
  });

  it("gives a courier the five-cell dock without a More destination", async () => {
    await workspaceShell("/courier/deliveries");
    expect(dockHrefs(findDock("courier"))).toEqual([
      "/courier",
      "/courier/deliveries",
      "/courier/map",
      "/courier/earnings",
      "/courier/settings",
    ]);
    expect(
      findDock("courier")
        .querySelector('a[href="/courier/deliveries"]')
        ?.getAttribute("aria-current"),
    ).toBe("page");
  });

  it("keeps the application experience dock-free before approval", async () => {
    route.path = "/courier/register/personal";
    actor.value = {
      id: "u1",
      name: "Ada Otieno",
      email: "ada@example.test",
      role: UserRole.COURIER,
    };
    await renderServer(Promise.resolve(CourierApplicationShell({ children: <div /> })));

    expect(document.querySelector('[data-mobile-dock="courier"]')).toBeNull();
    expect(document.querySelector(".mobile-chrome-panel")).not.toBeNull();
    expect(document.querySelector("main")?.className).toContain("mobile-fields");
    const hrefs = [...document.querySelectorAll("a[href]")].map(
      (link) => link.getAttribute("href") ?? "",
    );
    for (const hidden of [
      "/courier/offers",
      "/courier/deliveries",
      "/courier/map",
      "/courier/earnings",
      "/courier/performance",
      "/courier/reviews",
      "/courier/notifications",
      "/courier/settings",
    ]) {
      expect(hrefs).not.toContain(hidden);
    }
  });

  it("gives a delivery company its own list instead", async () => {
    await companyShell();
    expect(dockHrefs(findDock("courier"))).toEqual([
      "/courier/company",
      "/courier/company/drivers",
      "/courier/company/vehicles",
    ]);
  });

  it("renders no delivery dock for a role that has no delivery work", () => {
    for (const role of [UserRole.ADMIN, UserRole.VENDOR, UserRole.CUSTOMER]) {
      const { container } = renderClient(<CourierBottomNav role={role} />);
      expect(container.querySelector("nav"), role).toBeNull();
    }
  });
});

describe("no role reaches another role's bar", () => {
  it("keeps the buyer, seller and delivery docks apart", () => {
    route.path = "/";
    const buyer = renderClient(
      <BottomNavView
        cartCount={0}
        accountHref="/sign-in"
        accountLabel="Sign in"
        signedIn={false}
      />,
    );
    const buyerHrefs = dockHrefs(buyer.container.querySelector("nav"));

    const seller = renderClient(<StudioBottomNav />);
    const sellerHrefs = dockHrefs(seller.container.querySelector("nav"));

    route.path = "/courier";
    const courier = renderClient(<CourierBottomNav role={UserRole.COURIER} />);
    const courierHrefs = dockHrefs(courier.container.querySelector("nav"));

    expect(buyerHrefs.filter((href) => href.startsWith("/admin"))).toEqual([]);
    expect(buyerHrefs.filter((href) => href.startsWith("/vendor/"))).toEqual([]);
    expect(buyerHrefs.filter((href) => href.startsWith("/courier"))).toEqual([]);
    // A guest is sent to sign-in, not into an empty account page.
    expect(buyerHrefs).toContain("/sign-in");

    expect(sellerHrefs.every((href) => href.startsWith("/vendor"))).toBe(true);
    expect(courierHrefs.every((href) => href.startsWith("/courier"))).toBe(true);
  });

  it("keeps the studio strip and the account destinations out of a courier's shell", async () => {
    route.path = "/courier";
    actor.value = {
      id: "u1",
      name: "Ada Otieno",
      email: "ada@example.test",
      role: UserRole.COURIER,
    };
    await renderServer(
      Promise.resolve(
        CourierWorkspaceShell({
          actor: { id: "u1", name: "Ada Otieno", email: "ada@example.test" },
          children: <div />,
        }),
      ),
    );

    const hrefs = [...document.querySelectorAll("a[href]")].map(
      (link) => link.getAttribute("href") ?? "",
    );
    expect(hrefs.filter((href) => href.startsWith("/vendor"))).toEqual([]);
    expect(hrefs.filter((href) => href.startsWith("/admin"))).toEqual([]);
    expect(hrefs.filter((href) => href.startsWith("/account"))).toEqual([]);
    expect(within(findDock("courier")).getAllByRole("link")).toHaveLength(5);
  });
});

describe("authentication on a phone", () => {
  it("keeps the bottom bar off the form", () => {
    expect(authLayout).not.toContain("BottomNav");
    expect(authFrame).not.toContain("bottom-nav-clearance");
    expect(authFrame).toContain("mobile-fields");
  });
});
