import {
  LayoutDashboard,
  MoreHorizontal,
  Package,
  Receipt,
  Settings,
  ShoppingBag,
  Truck,
  UserRound,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";

/**
 * The seller workspace navigation map as plain data in a module with no `"use client"`.
 *
 * The floating rail (client) and the "More" page (a Server Component that iterates the same list) both
 * read this table. Values imported out of a `"use client"` module are replaced by client references, so a
 * Server Component that calls `.map()` on one gets a function-not-a-function error during its render and
 * the user lands on the app error boundary — which is why the data lives here rather than in a component.
 *
 * One list, three views of it. The rail shows every destination because a desktop has the height for it;
 * the dock shows the five a thumb reaches, and `studioMoreTabs` shows what the dock could not carry. A
 * destination declared once can therefore never be missing from one of the two.
 */
export interface StudioTab {
  href: string;
  labelKey: string;
  icon: LucideIcon;
  /** "/vendor" is a prefix of every studio route, so the dashboard has to match exactly. */
  exact?: boolean;
  /** Extra owned routes that keep a destination highlighted while the seller is inside them. */
  matches?: readonly string[];
  /** This destination is one of the five cells of the phone dock. */
  inDock?: boolean;
}

/** The eight operational destinations, in the order the floating rail lists them. */
const destinations = {
  dashboard: {
    href: "/vendor",
    labelKey: "studio.nav.dashboard",
    icon: LayoutDashboard,
    exact: true,
    matches: ["/vendor/notifications"],
    inDock: true,
  },
  products: {
    href: "/vendor/products",
    labelKey: "studio.nav.products",
    icon: Package,
    matches: ["/vendor/products"],
    inDock: true,
  },
  orders: {
    href: "/vendor/orders",
    labelKey: "studio.nav.orders",
    icon: ShoppingBag,
    matches: ["/vendor/orders"],
    inDock: true,
  },
  deliveries: {
    href: "/vendor/deliveries",
    labelKey: "studio.nav.deliveries",
    icon: Truck,
    matches: ["/vendor/deliveries"],
    inDock: true,
  },
  drivers: {
    href: "/vendor/couriers",
    labelKey: "studio.nav.drivers",
    icon: Users,
  },
  earnings: {
    href: "/vendor/earnings",
    labelKey: "studio.nav.earnings",
    icon: Wallet,
    matches: ["/vendor/payouts"],
  },
  receipts: {
    href: "/vendor/receipts",
    labelKey: "studio.nav.receipts",
    icon: Receipt,
  },
  settings: {
    href: "/vendor/settings",
    labelKey: "studio.nav.settings",
    icon: Settings,
    matches: ["/vendor/onboarding"],
  },
} satisfies Record<string, StudioTab>;

/** The rail, top to bottom. */
export const studioSidebarTabs: readonly StudioTab[] = [
  destinations.dashboard,
  destinations.products,
  destinations.orders,
  destinations.deliveries,
  destinations.drivers,
  destinations.earnings,
  destinations.receipts,
  destinations.settings,
];

/** The dock's first four cells; "More" is appended by `studioDockTabs` rather than being one of them. */
export const studioDockDestinations: readonly StudioTab[] = studioSidebarTabs.filter(
  (tab) => tab.inDock,
);

/** The overflow cell, declared on its own so the dock can append it without reaching back by index. */
export const studioMoreTab: StudioTab = {
  href: "/vendor/more",
  labelKey: "studio.nav.more",
  icon: MoreHorizontal,
};

/** The five cells the phone bar shows, left to right. */
export const studioDockTabs: readonly StudioTab[] = [
  { ...destinations.dashboard, labelKey: "studio.nav.home" },
  ...studioDockDestinations.filter((tab) => tab.href !== destinations.dashboard.href),
  studioMoreTab,
];

/**
 * What the "More" page carries: the four rail destinations the dock could not, then the three account
 * controls that live in the rail's footer on a desktop. `shopProfile`, `storefront` and `signOut` are
 * described here so the phone and the desktop offer the same exits.
 */
export const studioMoreNavTabs: readonly StudioTab[] = [
  destinations.drivers,
  destinations.earnings,
  destinations.receipts,
  destinations.settings,
];

export const studioShopProfileTab: StudioTab = {
  href: "/vendor/shop",
  labelKey: "studio.nav.shopProfile",
  icon: UserRound,
};

/** Longest prefix of `pathname` this tab owns, or -1 when it owns none. */
function ownedPrefixLength(pathname: string, tab: StudioTab): number {
  if (tab.exact) return pathname === tab.href ? tab.href.length : -1;
  let best = pathname.startsWith(tab.href) ? tab.href.length : -1;
  for (const prefix of tab.matches ?? []) {
    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) {
      best = Math.max(best, prefix.length);
    }
  }
  return best;
}

/**
 * Whether a destination is the one the seller is standing in. `/vendor` alone is never a match for a
 * sub-page beyond those the dashboard owns, so Products keeps the highlight inside `/vendor/products/new`
 * without stealing it back on the way through.
 */
export function isStudioTabActive(pathname: string, tab: StudioTab): boolean {
  return ownedPrefixLength(pathname, tab) >= 0;
}

/**
 * The destination owning the longest prefix of the current path, for the header breadcrumb. The most
 * specific owner wins, so `/vendor/settings/security` reads as Settings rather than any broader match.
 */
export function activeStudioTab(pathname: string): StudioTab | null {
  let best: StudioTab | null = null;
  let bestLength = -1;
  for (const tab of studioSidebarTabs) {
    const length = ownedPrefixLength(pathname, tab);
    if (length > bestLength) {
      best = tab;
      bestLength = length;
    }
  }
  if (best && bestLength >= 0) return best;
  for (const tab of [studioShopProfileTab, studioMoreTab]) {
    if (pathname === tab.href || pathname.startsWith(`${tab.href}/`)) return tab;
  }
  return null;
}
