// @vitest-environment jsdom

import { act, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Every mobile bottom bar follows the direction the page was last moved in: it is there while the page is
 * worked downward, away while it is scrolled back up, and always there at the top.
 *
 * The rule lives in one hook (`src/components/mobile/use-scroll-tuck.ts`) and the reveal in one component
 * (`MobileDock`), so the first section drives that rule through the seller's bar, which is where it is
 * cheapest to read. The second section puts every role's dock on the page and checks it answers the same
 * way, because a shared rule that only one bar implements is not a shared rule. The third holds the part
 * that is not a rule at all: the bars that open an overlay stand that behaviour down while it is up.
 *
 * What is held to throughout is the *rule*, not the animation: a dock is two elements — the pinned box and
 * the panel inside it — whose classes answer for the whole state, so each case drives the scroll to a
 * position and reads the bar back. The slide itself belongs to CSS and is asserted once, by name, rather
 * than by measuring a transition that jsdom does not run.
 */

const route = vi.hoisted(() => ({ path: "/" }));

vi.mock("next/navigation", () => ({
  usePathname: () => route.path,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));
// The admin's More sheet is the existing drawer; this suite only needs to know the dock considers it open.
vi.mock("@/components/admin/admin-top-nav", () => ({ AdminNavDrawer: () => null }));
vi.mock("@/features/identity/actions", () => ({ signOutAction: vi.fn() }));

import { AccountNav } from "@/components/account/account-nav";
import { AdminBottomNav } from "@/components/admin/admin-bottom-nav";
import { CourierBottomNav } from "@/components/delivery/courier-bottom-nav";
import { BottomNavView } from "@/components/storefront/bottom-nav-view";
import { StudioBottomNav } from "@/components/vendor/studio-bottom-nav";
import { UserRole } from "@/generated/prisma/enums";
import { I18nProvider } from "@/i18n/client";

const VIEWPORT_HEIGHT = 740;
const LONG_PAGE = 4000;

/** The distance a panel travels: its own height, plus the gap the bar keeps off the bottom edge. */
const TUCK = "translate-y-[calc(100%+0.75rem+env(safe-area-inset-bottom))]";

let scrollY = 0;

function geometry({
  scrollHeight = LONG_PAGE,
  innerWidth = 390,
  innerHeight = VIEWPORT_HEIGHT,
}: { scrollHeight?: number; innerWidth?: number; innerHeight?: number } = {}) {
  // Every case starts from the top of its own page, so nothing carries over from the one before it.
  scrollY = 0;
  Object.defineProperty(window, "scrollY", { configurable: true, get: () => scrollY });
  Object.defineProperty(window, "innerWidth", { configurable: true, value: innerWidth });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: innerHeight });
  Object.defineProperty(document.documentElement, "scrollHeight", {
    configurable: true,
    value: scrollHeight,
  });
}

/** Move the page and let the frame the handler scheduled run. */
async function scrollTo(next: number) {
  scrollY = next;
  Object.defineProperty(window, "scrollY", { configurable: true, get: () => scrollY });
  await act(async () => {
    window.dispatchEvent(new Event("scroll"));
    await new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(null)));
    });
  });
}

/** Down into the page, then back up out of it — the two moves the bar is asked to tell apart. */
async function scrollDownThenUp(from: number, to: number) {
  await scrollTo(from);
  await scrollTo(to);
}

function dock(name: string): HTMLElement {
  const bar = document.querySelector(`[data-mobile-dock="${name}"]`);
  expect(bar).not.toBeNull();
  return bar as HTMLElement;
}

function panel(name: string): HTMLElement {
  const glass = dock(name).querySelector(":scope > div");
  expect(glass).not.toBeNull();
  return glass as HTMLElement;
}

/**
 * Whether the bar is away, and whether being away is safe: the panel slides, the pinned box that holds it
 * stays nailed to the bottom edge, and nothing behind a hidden bar can be tapped or tabbed into.
 */
function isTucked(name: string): boolean {
  const classes = panel(name).className;
  const tucked = classes.includes(TUCK);

  if (tucked) {
    // Nothing may answer for the same property with a smaller claim: `motion-reduce:translate-y-0` is a
    // different modifier and stays, a bare `translate-y-0` after the tuck would cancel it.
    expect(classes.split(/\s+/)).not.toContain("translate-y-0");
    expect(dock(name).className).toContain("pointer-events-none");
    expect(dock(name).hasAttribute("inert")).toBe(true);
    // The motion is never on the fixed box: a transform there is how a bar rides the scroll, and it makes
    // that box the backdrop root of the glass, which would frost an empty panel instead of the page.
    expect(dock(name).className).not.toMatch(/(^|\s)(-)?translate/);
  } else {
    expect(dock(name).className).not.toContain("pointer-events-none");
    expect(dock(name).hasAttribute("inert")).toBe(false);
  }
  return tucked;
}

/**
 * jsdom has no matchMedia, and a dock asks it two questions before it moves: whether the display prefers
 * reduced motion, and whether the viewport is still a phone.
 */
function media({ reduced = false, phone = true }: { reduced?: boolean; phone?: boolean } = {}) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: vi.fn((query: string) => ({
      matches: query.includes("prefers-reduced-motion") ? reduced : phone,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
}

beforeEach(() => {
  media();
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** The seller's bar, which every rule case is driven through. */
function renderSellerDock() {
  route.path = "/vendor/products";
  return render(
    <I18nProvider>
      <StudioBottomNav />
    </I18nProvider>,
  );
}

describe("the rule, as the page is scrolled", () => {
  it("is present at the top of the page", async () => {
    geometry();
    renderSellerDock();
    await scrollTo(0);
    expect(isTucked("studio")).toBe(false);
  });

  it("stays there while the page is worked downward", async () => {
    geometry();
    renderSellerDock();
    await scrollTo(600);
    await scrollTo(1400);
    await scrollTo(2200);
    expect(isTucked("studio")).toBe(false);
  });

  it("slides away when the page is scrolled back up", async () => {
    geometry();
    renderSellerDock();
    await scrollTo(1800);
    expect(isTucked("studio")).toBe(false);
    await scrollTo(1500);
    expect(isTucked("studio")).toBe(true);
  });

  it("stays away while the upward scroll continues", async () => {
    geometry();
    renderSellerDock();
    await scrollTo(2400);
    await scrollTo(1700);
    await scrollTo(1100);
    await scrollTo(500);
    expect(isTucked("studio")).toBe(true);
  });

  it("is away all the way up the page and present again at the top of it", async () => {
    geometry();
    renderSellerDock();
    await scrollTo(1800);
    await scrollTo(60);
    // Still on the way up, so still out of the way — the bar does not spend the trip covering content.
    expect(isTucked("studio")).toBe(true);
    await scrollTo(12);
    expect(isTucked("studio")).toBe(false);
    await scrollTo(0);
    expect(isTucked("studio")).toBe(false);
  });

  it("pops back up the moment the direction turns downward again", async () => {
    geometry();
    renderSellerDock();
    await scrollDownThenUp(2000, 1200);
    expect(isTucked("studio")).toBe(true);
    await scrollTo(1600);
    expect(isTucked("studio")).toBe(false);
  });

  it("is present at the end of a long page", async () => {
    geometry();
    renderSellerDock();
    await scrollTo(2200);
    await scrollTo(3900);
    expect(isTucked("studio")).toBe(false);
  });
});

describe("what the rule refuses to react to", () => {
  it("ignores a nudge smaller than the threshold", async () => {
    geometry();
    renderSellerDock();
    await scrollTo(1200);
    expect(isTucked("studio")).toBe(false);
    // Rubber-band overscroll, a trackpad's last pixel, a keyboard nudge: none of them moves the bar.
    await scrollTo(1196);
    await scrollTo(1193);
    expect(isTucked("studio")).toBe(false);
  });

  it("never tucks a page too short to scroll", async () => {
    geometry({ scrollHeight: VIEWPORT_HEIGHT + 60 });
    renderSellerDock();
    await scrollTo(0);
    await scrollTo(60);
    expect(isTucked("studio")).toBe(false);
  });

  it("never tucks where the dock is not on screen", async () => {
    media({ phone: false });
    geometry();
    renderSellerDock();
    await scrollTo(2400);
    await scrollTo(1200);
    expect(isTucked("studio")).toBe(false);
  });

  it("stays exactly where it is when motion is reduced", async () => {
    media({ reduced: true });
    geometry();
    renderSellerDock();
    await scrollTo(2600);
    await scrollTo(900);
    expect(isTucked("studio")).toBe(false);
  });
});

describe("every role's dock answers the same way", () => {
  const roles = [
    {
      name: "storefront",
      path: "/",
      view: <BottomNavView cartCount={2} accountHref="/account" accountLabel="Account" signedIn />,
      hrefs: ["/", "/vendors", "/cart", "/account"],
    },
    {
      name: "account",
      path: "/account/orders",
      view: <AccountNav variant="bottom" unreadCount={0} />,
      hrefs: [
        "/account",
        "/account/wishlist",
        "/account/orders",
        "/account/deliveries",
        "/cart",
        "/account/settings",
      ],
    },
    {
      name: "courier",
      path: "/courier/deliveries",
      view: <CourierBottomNav role={UserRole.COURIER} />,
      hrefs: [
        "/courier",
        "/courier/deliveries",
        "/courier/map",
        "/courier/earnings",
        "/courier/settings",
      ],
    },
    {
      name: "admin",
      path: "/admin/vendors",
      view: <AdminBottomNav />,
      hrefs: ["/admin", "/admin/vendors", "/admin/users", "/admin/orders"],
    },
    {
      name: "studio",
      path: "/vendor/orders",
      view: <StudioBottomNav />,
      hrefs: [
        "/vendor",
        "/vendor/products",
        "/vendor/orders",
        "/vendor/deliveries",
        "/vendor/more",
      ],
    },
  ];

  beforeEach(() => {
    geometry();
  });

  it.each(roles)("$name: one chrome, one rule", async ({ name, path, view, hrefs }) => {
    route.path = path;
    render(<I18nProvider>{view}</I18nProvider>);

    // The same panel the chrome suite reads: navy, 22px of corner, pinned below `lg`, and the motion on it.
    expect(panel(name).className).toContain("mobile-chrome-panel");
    expect(dock(name).className).toContain("fixed");
    expect(dock(name).className).toContain("lg:hidden");
    expect(panel(name).className).toContain("transition-transform");
    expect(panel(name).className).toContain("duration-300");

    await scrollTo(0);
    expect(isTucked(name)).toBe(false);
    await scrollTo(1600);
    expect(isTucked(name)).toBe(false);
    await scrollTo(900);
    expect(isTucked(name)).toBe(true);
    await scrollTo(1500);
    expect(isTucked(name)).toBe(false);

    // And nothing about where the bar went changed what it points at.
    const links = [...dock(name).querySelectorAll("a[href]")].map((a) => a.getAttribute("href"));
    expect(links).toEqual(hrefs);
  });

  it("keeps a role out of the bar when it has no bar at all", async () => {
    geometry();
    route.path = "/courier";
    render(
      <I18nProvider>
        <CourierBottomNav role={null} />
      </I18nProvider>,
    );

    expect(document.querySelector('[data-mobile-dock="courier"]')).toBeNull();
  });
});

describe("a bar that is holding an overlay open", () => {
  /** Open the More cell, which is a button in the row rather than a destination. */
  async function openMore(name: string) {
    const trigger = dock(name).querySelector("button");
    expect(trigger).not.toBeNull();
    await act(async () => {
      fireEvent.click(trigger as HTMLElement);
    });
  }

  it("gives the buyer's bar back to the sheet it opened", async () => {
    geometry();
    route.path = "/";
    render(
      <I18nProvider>
        <BottomNavView cartCount={0} accountHref="/account" accountLabel="Account" signedIn />
      </I18nProvider>,
    );

    await openMore("storefront");
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();

    // Part-way up the page, where the bar would otherwise be away: it stays, because closing the sheet
    // hands focus back to the cell that opened it, and an inert bar has nothing to hand it to.
    await scrollTo(2000);
    await scrollTo(1000);
    expect(isTucked("storefront")).toBe(false);
  });

  it("gives the admin's bar back to the drawer it opened", async () => {
    geometry();
    route.path = "/admin";
    render(
      <I18nProvider>
        <AdminBottomNav />
      </I18nProvider>,
    );

    await scrollTo(2000);
    await scrollTo(1200);
    expect(isTucked("admin")).toBe(true);

    await openMore("admin");
    expect(isTucked("admin")).toBe(false);

    await scrollTo(600);
    expect(isTucked("admin")).toBe(false);
  });
});

describe("the animation and the page around it", () => {
  it("animates the panel with a transform, at the length the brief asks for", () => {
    geometry();
    renderSellerDock();
    const classes = panel("studio").className;

    // Transform, not top or margin: the panel is painted once and only its position is interpolated.
    expect(classes).toContain("transition-transform");
    expect(classes).toContain("duration-300");
    expect(classes).toMatch(/ease-\[cubic-bezier\(0\.22,1,0\.36,1\)\]/);
    // …and the same bar with motion reduced does not move at all.
    expect(classes).toContain("motion-reduce:transition-none");
    expect(classes).toContain("motion-reduce:translate-y-0");
  });

  it("clears the gap the bar keeps off the bottom edge, not just its own height", async () => {
    geometry();
    renderSellerDock();
    await scrollTo(2000);
    await scrollTo(1200);
    // `translate-y-full` would stop 12px short, leaving a band of navy over the last row of the page.
    expect(panel("studio").className).toContain(TUCK);
    expect(panel("studio").className).not.toContain("translate-y-full");
  });

  it("keeps the shared panel, its route and its destinations", async () => {
    geometry();
    renderSellerDock();
    await scrollTo(2000);
    await scrollTo(1200);

    expect(panel("studio").className).toContain("rounded-[22px]");
    expect(panel("studio").className).toContain("bg-primary/80");
    expect(dock("studio").className).toContain("fixed");
    expect(dock("studio").className).toContain(
      "bottom-[calc(0.75rem+env(safe-area-inset-bottom))]",
    );

    const hrefs = [...dock("studio").querySelectorAll("a[href]")].map((a) =>
      a.getAttribute("href"),
    );
    expect(hrefs).toEqual([
      "/vendor",
      "/vendor/products",
      "/vendor/orders",
      "/vendor/deliveries",
      "/vendor/more",
    ]);
    expect(
      dock("studio").querySelector('a[href="/vendor/products"]')?.getAttribute("aria-current"),
    ).toBe("page");
  });

  it("moves nothing sideways, so no dock gains a horizontal scroll", async () => {
    geometry();
    renderSellerDock();
    await scrollTo(2000);
    await scrollTo(1200);
    // The only axis the reveal touches is the one the page already scrolls on.
    expect(panel("studio").className).not.toMatch(/translate-x-/);
  });
});

describe("the listener", () => {
  it("is taken off the window when the bar goes away", () => {
    const detached = vi.spyOn(window, "removeEventListener");

    geometry();
    const { unmount } = renderSellerDock();
    expect(detached).not.toHaveBeenCalled();

    unmount();
    const types = detached.mock.calls.map((call) => call[0]);
    expect(types.filter((type) => type === "scroll")).toHaveLength(1);
    expect(types.filter((type) => type === "resize")).toHaveLength(1);
  });
});
