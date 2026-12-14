import {
  Bell,
  Building2,
  Car,
  Gauge,
  Inbox,
  LayoutDashboard,
  Map,
  Package,
  Settings,
  Star,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { UserRole } from "@/generated/prisma/enums";

/**
 * The delivery navigation map as plain data in a module with no `"use client"`, so the courier shell
 * (a Server Component that translates the labels) and the mobile dock (a Client Component) read one
 * table rather than three that can drift.
 *
 * One destination list, two views of it. Desktop shows every destination in the floating rail; a phone
 * shows the five it can fit in the dock and reaches the rest through the pages they belong to — offers
 * from the delivery tab strip, performance/reviews/notifications from their own pages and the dashboard.
 *
 * Two role lists, not one filtered at render time: an independent courier and a delivery company see
 * different destinations, and neither ever receives the other's entries.
 */
export interface CourierTab {
  href: string;
  labelKey: string;
  icon: LucideIcon;
  /** "/courier" is a prefix of its own sub-pages, so it matches exactly. */
  exact?: boolean;
  /** Extra owned routes that keep a destination highlighted while the courier is inside them. */
  matches?: readonly string[];
}

/** The nine operational destinations, in the order the desktop rail lists them. */
const destinations = {
  dashboard: {
    href: "/courier",
    labelKey: "delivery.nav.dashboard",
    icon: LayoutDashboard,
    exact: true,
    matches: ["/courier/preview"],
  },
  offers: { href: "/courier/offers", labelKey: "delivery.nav.offers", icon: Inbox },
  deliveries: {
    href: "/courier/deliveries",
    labelKey: "delivery.nav.deliveries",
    icon: Package,
    matches: ["/courier/shipments"],
  },
  map: { href: "/courier/map", labelKey: "delivery.nav.map", icon: Map },
  earnings: { href: "/courier/earnings", labelKey: "delivery.nav.earnings", icon: Wallet },
  performance: { href: "/courier/performance", labelKey: "delivery.nav.performance", icon: Gauge },
  reviews: { href: "/courier/reviews", labelKey: "delivery.nav.reviews", icon: Star },
  notifications: {
    href: "/courier/notifications",
    labelKey: "delivery.nav.notifications",
    icon: Bell,
  },
  settings: {
    href: "/courier/settings",
    labelKey: "delivery.nav.settings",
    icon: Settings,
    matches: [
      "/courier/profile",
      "/courier/identity",
      "/courier/documents",
      "/courier/details",
      "/courier/support",
    ],
  },
} satisfies Record<string, CourierTab>;

export const courierSidebarTabs: readonly CourierTab[] = [
  destinations.dashboard,
  destinations.offers,
  destinations.deliveries,
  destinations.map,
  destinations.earnings,
  destinations.performance,
  destinations.reviews,
  destinations.notifications,
  destinations.settings,
];

/** The dock keeps the five cells a phone can label legibly; "More" is not one of them. */
export const courierDockTabs: readonly CourierTab[] = [
  { ...destinations.dashboard, labelKey: "delivery.nav.home" },
  destinations.deliveries,
  destinations.map,
  destinations.earnings,
  destinations.settings,
];

export const deliveryCompanyTabs: readonly CourierTab[] = [
  { href: "/courier/company", labelKey: "delivery.nav.company", icon: Building2, exact: true },
  { href: "/courier/company/drivers", labelKey: "delivery.nav.drivers", icon: Users },
  { href: "/courier/company/vehicles", labelKey: "delivery.nav.vehicles", icon: Car },
];

/** The phone bar: a courier gets the five-cell dock, a company its three console pages. */
export function courierTabsForRole(role: UserRole | null | undefined): readonly CourierTab[] {
  if (role === "COURIER") return courierDockTabs;
  if (role === "DELIVERY_COMPANY") return deliveryCompanyTabs;
  return [];
}

/** The desktop rail. A delivery company keeps its existing console chrome instead of this rail. */
export function courierSidebarTabsForRole(
  role: UserRole | null | undefined,
): readonly CourierTab[] {
  if (role === "COURIER") return courierSidebarTabs;
  if (role === "DELIVERY_COMPANY") return deliveryCompanyTabs;
  return [];
}

export function isCourierTabActive(pathname: string, tab: CourierTab): boolean {
  if (tab.exact) return pathname === tab.href;
  if (pathname.startsWith(tab.href)) return true;
  return (tab.matches ?? []).some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/** Longest prefix of `pathname` this tab owns, or -1 when it owns none. */
function ownedPrefixLength(pathname: string, tab: CourierTab): number {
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
 * The active destination for the desktop header breadcrumb: the entry owning the longest prefix of the
 * current path, so `/courier/settings/vehicle` reads as Settings rather than any broader match winning.
 */
export function activeCourierTab(pathname: string): CourierTab | null {
  let best: CourierTab | null = null;
  let bestLength = -1;
  for (const tab of courierSidebarTabs) {
    const length = ownedPrefixLength(pathname, tab);
    if (length > bestLength) {
      best = tab;
      bestLength = length;
    }
  }
  return best;
}
