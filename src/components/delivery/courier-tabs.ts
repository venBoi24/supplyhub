import {
  Building2,
  Car,
  FileText,
  IdCard,
  LayoutDashboard,
  type LucideIcon,
  UserRound,
  Users,
} from "lucide-react";
import type { UserRole } from "@/generated/prisma/enums";

/**
 * The delivery navigation map as plain data in a module with no `"use client"`, so the courier layout
 * (a Server Component that translates the labels for the desktop tab bar) and the mobile dock (a Client
 * Component) read one list rather than two that can drift.
 *
 * Two lists, not one filtered by role at render time: a courier and a delivery company see different
 * destinations, and neither ever receives the other's entries. The layout picks the list from the signed-in
 * actor's role, so the dock cannot leak one role's routes into the other's bar.
 */
export interface CourierTab {
  href: string;
  labelKey: string;
  icon: LucideIcon;
  /** "/courier" and "/courier/company" are prefixes of their own sub-pages, so they match exactly. */
  exact?: boolean;
}

export const courierTabs: readonly CourierTab[] = [
  { href: "/courier", labelKey: "delivery.nav.dashboard", icon: LayoutDashboard, exact: true },
  { href: "/courier/identity", labelKey: "delivery.nav.identity", icon: IdCard },
  { href: "/courier/documents", labelKey: "delivery.nav.documents", icon: FileText },
  { href: "/courier/profile", labelKey: "delivery.nav.profile", icon: UserRound },
];

export const deliveryCompanyTabs: readonly CourierTab[] = [
  { href: "/courier/company", labelKey: "delivery.nav.company", icon: Building2, exact: true },
  { href: "/courier/company/drivers", labelKey: "delivery.nav.drivers", icon: Users },
  { href: "/courier/company/vehicles", labelKey: "delivery.nav.vehicles", icon: Car },
];

/** Any other role — a buyer, a seller, an admin — gets no delivery bar at all. */
export function courierTabsForRole(role: UserRole | null | undefined): readonly CourierTab[] {
  if (role === "COURIER") return courierTabs;
  if (role === "DELIVERY_COMPANY") return deliveryCompanyTabs;
  return [];
}

export function isCourierTabActive(pathname: string, tab: CourierTab): boolean {
  return tab.exact ? pathname === tab.href : pathname.startsWith(tab.href);
}
