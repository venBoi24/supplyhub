"use client";

import {
  LayoutDashboard,
  Package,
  ReceiptText,
  ShieldCheck,
  Store,
  Truck,
  UserRound,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { useI18n } from "@/i18n/client";
import { cn } from "@/lib/utils/cn";

// Shared by the desktop top tab bar (StudioNav) and the mobile bottom bar
// (StudioBottomNav) so both stay in sync. Overview is always first and clickable.
export const studioTabs = [
  {
    href: "/vendor",
    labelKey: "studio.overview",
    icon: LayoutDashboard,
    active: (pathname: string) => pathname === "/vendor",
  },
  {
    href: "/vendor/company",
    labelKey: "studio.companyDetails",
    icon: UserRound,
    active: (pathname: string) => pathname.startsWith("/vendor/company"),
  },
  {
    href: "/vendor/shop",
    labelKey: "studio.shopDetails",
    icon: Store,
    active: (pathname: string) => pathname.startsWith("/vendor/shop"),
  },
  {
    href: "/vendor/verification",
    labelKey: "studio.verification",
    icon: ShieldCheck,
    active: (pathname: string) => pathname.startsWith("/vendor/verification"),
  },
  {
    href: "/vendor/products",
    labelKey: "studio.products",
    icon: Package,
    active: (pathname: string) => pathname.startsWith("/vendor/products"),
  },
  {
    href: "/vendor/orders",
    labelKey: "studio.orders",
    icon: ReceiptText,
    active: (pathname: string) => pathname.startsWith("/vendor/orders"),
  },
  {
    href: "/vendor/deliveries",
    labelKey: "studio.deliveries",
    icon: Truck,
    active: (pathname: string) =>
      pathname.startsWith("/vendor/deliveries") || pathname.startsWith("/vendor/couriers"),
  },
  {
    href: "/vendor/earnings",
    labelKey: "studio.earnings",
    icon: Wallet,
    active: (pathname: string) => pathname.startsWith("/vendor/earnings"),
  },
] as const;

export function StudioNav() {
  const pathname = usePathname();
  const { t } = useI18n();

  return (
    <nav aria-label={t("studio.nav")} className="hidden border-b border-border bg-surface lg:block">
      <div className="mx-auto flex w-full max-w-[1180px] flex-wrap gap-0.5 px-4 sm:px-6">
        {studioTabs.map((tab) => {
          const active = tab.active(pathname);

          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "inline-flex h-11 shrink-0 items-center border-b-2 px-3 text-xs font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none",
                active
                  ? "border-accent text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {t(tab.labelKey)}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
