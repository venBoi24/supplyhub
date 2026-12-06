"use client";

import {
  Bell,
  Heart,
  LayoutGrid,
  Package,
  Settings,
  ShoppingCart,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { useT } from "@/i18n/client";
import { cn } from "@/lib/utils/cn";

interface AccountNavItem {
  href: string;
  labelKey: string;
  icon: LucideIcon;
  /** "/account" is a prefix of every other destination, so it must match exactly. */
  exact?: boolean;
  /** The cart lives outside the account tree, so it is only current on itself. */
  external?: boolean;
  /**
   * A phone bar has room for five comfortable targets at 320px, so alerts stay out of it
   * and live in the account top bar instead.
   */
  bottomBar?: boolean;
}

/**
 * One list, two shapes: a vertical rail inside the desktop sidebar and a fixed bar above
 * the home indicator below `lg`. Keeping them in one component means the destinations
 * cannot drift apart between breakpoints, and the bottom bar reuses the rail's icons and
 * order so the same five places look and read the same way on every screen.
 */
export const ACCOUNT_NAV_ITEMS: readonly AccountNavItem[] = [
  {
    href: "/account",
    labelKey: "account.shell.home",
    icon: LayoutGrid,
    exact: true,
    bottomBar: true,
  },
  { href: "/account/wishlist", labelKey: "account.shell.wishlist", icon: Heart, bottomBar: true },
  { href: "/account/notifications", labelKey: "account.shell.notifications", icon: Bell },
  { href: "/account/orders", labelKey: "account.shell.orders", icon: Package, bottomBar: true },
  {
    href: "/cart",
    labelKey: "account.shell.cart",
    icon: ShoppingCart,
    external: true,
    bottomBar: true,
  },
  {
    href: "/account/settings",
    labelKey: "account.shell.settings",
    icon: Settings,
    bottomBar: true,
  },
];

function isActive(pathname: string, item: AccountNavItem): boolean {
  if (item.external) {
    return pathname === item.href;
  }

  return item.exact ? pathname === item.href : pathname.startsWith(item.href);
}

export function AccountNav({
  variant,
  unreadCount = 0,
  className,
}: {
  variant: "rail" | "bottom";
  unreadCount?: number;
  className?: string;
}) {
  const pathname = usePathname();
  const t = useT();
  const items =
    variant === "bottom" ? ACCOUNT_NAV_ITEMS.filter((item) => item.bottomBar) : ACCOUNT_NAV_ITEMS;

  if (variant === "bottom") {
    return (
      <nav
        data-account-bar
        aria-label={t("account.menu")}
        className={cn(
          "fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 backdrop-blur-md supports-[backdrop-filter]:bg-background/85",
          // The bar sits over the home indicator, so its own padding keeps the icons clear.
          "pb-[env(safe-area-inset-bottom)] lg:hidden",
          className,
        )}
      >
        {/* Five equal columns: at 320px each target is 64px wide, and the row is 64px tall. */}
        <div className="mx-auto grid h-16 w-full max-w-lg grid-cols-5 items-stretch">
          {items.map((item) => {
            const active = isActive(pathname, item);
            const Icon = item.icon;

            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className="group flex flex-col items-center justify-center gap-1 rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
              >
                <span
                  className={cn(
                    "grid h-7 w-12 place-items-center rounded-full transition-colors",
                    active
                      ? "bg-accent-soft text-accent"
                      : "text-muted-foreground group-hover:bg-surface-muted group-hover:text-foreground",
                  )}
                >
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <span
                  className={cn(
                    "w-full truncate px-1 text-center text-[0.625rem] leading-none tracking-[0.01em]",
                    active
                      ? "font-semibold text-accent"
                      : "font-medium text-muted-foreground group-hover:text-foreground",
                  )}
                >
                  {t(item.labelKey)}
                </span>
              </Link>
            );
          })}
        </div>
      </nav>
    );
  }

  return (
    <nav aria-label={t("account.menu")} className={cn("flex flex-col gap-1", className)}>
      {items.map((item) => {
        const active = isActive(pathname, item);
        const Icon = item.icon;
        const badge = item.href === "/account/notifications" ? unreadCount : 0;

        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors",
              "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none",
              active
                ? "bg-accent-soft text-accent"
                : "text-muted-foreground hover:bg-surface-muted hover:text-foreground",
            )}
          >
            <Icon className="size-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 truncate">{t(item.labelKey)}</span>
            {badge > 0 ? (
              <span className="ms-auto rounded-full bg-accent px-1.5 py-0.5 font-mono text-[0.625rem] leading-none text-accent-foreground tabular-nums">
                {badge > 99 ? "99+" : badge}
              </span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}
