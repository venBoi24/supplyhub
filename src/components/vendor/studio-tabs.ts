import {
  LayoutDashboard,
  MoreHorizontal,
  Package,
  ReceiptText,
  Settings,
  Truck,
  Users,
  Wallet,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

/**
 * The seller navigation map, as plain data in a module with no `"use client"`.
 *
 * This list is read at runtime by `StudioNav` and `StudioBottomNav` (client) and by the More page
 * (a Server Component that iterates it). Values imported out of a `"use client"` module are
 * replaced by client references, so a Server Component that calls `.map()` on one gets
 * "studioOverflowTabs.map is not a function" during its render — the page streams a 200 and the
 * user lands on the app error boundary. Keeping the data here, with the components importing it,
 * is what makes one list safe for both sides.
 *
 * One list drives the desktop tab bar, the mobile bottom bar and the mobile "More" page, so a
 * destination can never appear in one and be missing from another. `inBottomNav` marks the four
 * destinations a seller reaches with a thumb; everything else waits behind More.
 *
 * Company and shop details are not navigation entries: they are onboarding steps, and the only way
 * to edit them is the setup panel on the studio home page.
 */
export interface StudioTab {
  href: string;
  labelKey: string;
  icon: LucideIcon;
  active: (pathname: string) => boolean;
  inBottomNav: boolean;
}

export const studioTabs = [
  {
    href: "/vendor",
    labelKey: "studio.overview",
    icon: LayoutDashboard,
    active: (pathname: string) => pathname === "/vendor",
    inBottomNav: true,
  },
  {
    href: "/vendor/products",
    labelKey: "studio.products",
    icon: Package,
    active: (pathname: string) => pathname.startsWith("/vendor/products"),
    inBottomNav: true,
  },
  {
    href: "/vendor/orders",
    labelKey: "studio.orders",
    icon: ReceiptText,
    active: (pathname: string) => pathname.startsWith("/vendor/orders"),
    inBottomNav: true,
  },
  {
    href: "/vendor/settings",
    labelKey: "studio.settings",
    icon: Settings,
    active: (pathname: string) =>
      pathname.startsWith("/vendor/settings") || pathname.startsWith("/vendor/onboarding"),
    inBottomNav: true,
  },
  {
    href: "/vendor/deliveries",
    labelKey: "studio.deliveries",
    icon: Truck,
    active: (pathname: string) => pathname.startsWith("/vendor/deliveries"),
    inBottomNav: false,
  },
  {
    href: "/vendor/couriers",
    labelKey: "studio.couriers",
    icon: Users,
    active: (pathname: string) => pathname.startsWith("/vendor/couriers"),
    inBottomNav: false,
  },
  {
    href: "/vendor/earnings",
    labelKey: "studio.earnings",
    icon: Wallet,
    active: (pathname: string) => pathname.startsWith("/vendor/earnings"),
    inBottomNav: false,
  },
  {
    href: "/vendor/more",
    labelKey: "studio.more",
    icon: MoreHorizontal,
    active: (pathname: string) => pathname.startsWith("/vendor/more"),
    inBottomNav: false,
  },
] as const satisfies readonly StudioTab[];

/**
 * The mobile overflow cell, declared on its own so the bottom bar can append it without reaching
 * back into the array by index, which TypeScript would type as "maybe missing".
 */
const moreTab: StudioTab = {
  href: "/vendor/more",
  labelKey: "studio.more",
  icon: MoreHorizontal,
  active: (pathname: string) => pathname.startsWith("/vendor/more"),
  inBottomNav: false,
};

export const studioBottomTabs: readonly StudioTab[] = studioTabs.filter((tab) => tab.inBottomNav);

/** Overflow destinations listed on the "More" page, in display order. */
export const studioOverflowTabs: readonly StudioTab[] = studioTabs.filter(
  (tab) => !tab.inBottomNav && tab.href !== moreTab.href,
);

/** The five cells the mobile bar shows: four destinations plus More, left to right. */
export const studioMobileTabs: readonly StudioTab[] = [...studioBottomTabs, moreTab];
