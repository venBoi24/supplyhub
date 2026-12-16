"use client";

import {
  Banknote,
  Bell,
  ClipboardList,
  CreditCard,
  FolderTree,
  LayoutDashboard,
  Package,
  Settings,
  ShoppingCart,
  Store,
  Truck,
  Users,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { useI18n } from "@/i18n/client";
import { cn } from "@/lib/utils/cn";

const links = [
  {
    href: "/admin",
    labelKey: "admin.dashboard",
    icon: LayoutDashboard,
    active: (p: string) => p === "/admin",
  },
  {
    href: "/admin/notifications",
    labelKey: "admin.notifications.nav",
    icon: Bell,
    active: (p: string) => p.startsWith("/admin/notifications"),
  },
  {
    href: "/admin/users",
    labelKey: "admin.users",
    icon: Users,
    active: (p: string) => p.startsWith("/admin/users"),
  },
  {
    href: "/admin/vendors",
    labelKey: "admin.vendors",
    icon: Store,
    active: (p: string) => p.startsWith("/admin/vendors"),
  },
  {
    href: "/admin/posts",
    labelKey: "admin.posts",
    icon: Package,
    active: (p: string) => p.startsWith("/admin/posts"),
  },
  {
    href: "/admin/categories",
    labelKey: "admin.departments",
    icon: FolderTree,
    active: (p: string) => p.startsWith("/admin/categories"),
  },
  {
    href: "/admin/orders",
    labelKey: "admin.orders",
    icon: ShoppingCart,
    active: (p: string) => p.startsWith("/admin/orders"),
  },
  {
    href: "/admin/delivery",
    labelKey: "admin.delivery",
    icon: Truck,
    active: (p: string) => p.startsWith("/admin/delivery"),
  },
  {
    href: "/admin/payments",
    labelKey: "admin.payments",
    icon: CreditCard,
    active: (p: string) => p.startsWith("/admin/payments"),
  },
  {
    href: "/admin/payouts",
    labelKey: "admin.payouts",
    icon: Banknote,
    active: (p: string) => p.startsWith("/admin/payouts"),
  },
  {
    href: "/admin/reports",
    labelKey: "admin.reports",
    icon: ClipboardList,
    active: (p: string) => p.startsWith("/admin/reports"),
  },
  {
    href: "/admin/audit",
    labelKey: "admin.audit",
    icon: ClipboardList,
    active: (p: string) => p.startsWith("/admin/audit"),
  },
  {
    href: "/admin/settings",
    labelKey: "admin.settings",
    icon: Settings,
    active: (p: string) => p.startsWith("/admin/settings"),
  },
] as const;

/**
 * The glass surface both halves of the admin navigation are built from: the desktop rail and the
 * mobile drawer are the same floating object, so they must not drift apart visually. Translucent
 * navy surface, a blur that lets the page read through it, a hairline edge and a shadow long enough
 * to lift it off the background without a halo. `supports-` keeps the surface more solid where a blur
 * is unavailable, because translucency without blur just looks washed out.
 */
export const ADMIN_NAV_GLASS = cn(
  "rounded-[24px] border border-border/60",
  "bg-surface/80 supports-[backdrop-filter]:bg-surface/65 backdrop-blur-xl",
  "shadow-[0_22px_60px_-34px_rgb(6_10_20/0.6),0_2px_10px_-6px_rgb(6_10_20/0.35)]",
);

/** The layered highlight: light enters the top edge, so the panel reads as glass and not as paint. */
export const ADMIN_NAV_GLASS_HIGHLIGHT =
  "pointer-events-none absolute inset-0 rounded-[inherit] bg-[linear-gradient(152deg,rgb(255_255_255/0.14),rgb(255_255_255/0.05)_28%,transparent_58%)] shadow-[inset_0_1px_0_rgb(255_255_255/0.12)]";

/**
 * The desktop rail. Inset on all three open sides so the rounded corners are visible, sticky so the
 * floating panel stays where it is while a long report page scrolls inside its own rounded frame.
 */
export function AdminSidebar() {
  return (
    <aside className="hidden w-64 shrink-0 p-3 pr-2 lg:block">
      <div
        className={cn(
          "sticky top-3 flex max-h-[calc(100dvh-1.5rem)] flex-col overflow-hidden",
          ADMIN_NAV_GLASS,
        )}
      >
        <span aria-hidden="true" className={ADMIN_NAV_GLASS_HIGHLIGHT} />
        <div className="relative min-h-0 flex-1 overflow-y-auto p-4">
          <AdminNavLinks />
        </div>
      </div>
    </aside>
  );
}

export function AdminNavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const { t } = useI18n();

  return (
    <>
      <nav aria-label={t("admin.nav")} className="grid gap-1.5">
        {links.map((link) => {
          const active = link.active(pathname);
          const Icon = link.icon;
          return (
            <Link
              key={link.href}
              href={link.href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={cn(
                // The chips are translucent too, so the glass keeps reading through the list.
                "flex min-h-11 items-center gap-3 rounded-xl px-3.5 text-sm font-medium transition-colors",
                active
                  ? "bg-accent-soft/85 text-accent shadow-[inset_0_0_0_1px_rgb(249_115_22/0.22)]"
                  : "text-muted-foreground hover:bg-surface-muted/70 hover:text-foreground",
              )}
            >
              <Icon className="size-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{t(link.labelKey)}</span>
            </Link>
          );
        })}
      </nav>
      <div className="mt-6 border-t border-border/60 pt-4">
        <Link
          href="/"
          target="_blank"
          rel="noreferrer"
          onClick={onNavigate}
          className="flex min-h-11 items-center gap-3 rounded-xl px-3.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-surface-muted/70 hover:text-foreground"
        >
          <Store className="size-4 shrink-0" aria-hidden="true" />
          {t("admin.viewMarketplace")}
        </Link>
      </div>
    </>
  );
}
