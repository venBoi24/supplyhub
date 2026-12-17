"use client";

import {
  Bell,
  Heart,
  LayoutGrid,
  Package,
  Scale,
  Settings,
  ShoppingCart,
  Truck,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { MobileDock, MobileDockTab } from "@/components/mobile/mobile-chrome";
import { useScrollTuck } from "@/components/mobile/use-scroll-tuck";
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
   * A phone bar has room for six comfortable targets at 320px, so alerts stay out of it
   * and live in the account top bar instead.
   */
  bottomBar?: boolean;
}

/** One row, so the rail, the phone bar and the role links all look the same.
 *
 *  The shape is the seller studio's rail item: a roomy rounded target, a hairline ring in the accent
 *  colour when it is the destination you are standing in, and a bar of that colour down its edge. */
export const ACCOUNT_NAV_ITEM_CLASS =
  "relative flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

/**
 * One list, two shapes: a vertical rail inside the desktop sidebar and a fixed bar above
 * the home indicator below `lg`. Keeping them in one component means the destinations
 * cannot drift apart between breakpoints, and the bottom bar reuses the rail's icons and
 * order so the same six places look and read the same way on every screen.
 *
 * Every buyer destination is in this list. Nothing a buyer needs is left behind a second
 * menu, so the account rail is the whole of the account navigation.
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
    href: "/account/deliveries",
    labelKey: "account.shell.deliveries",
    icon: Truck,
    bottomBar: true,
  },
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
  // The document pack is public, so it belongs on the desktop rail but never in the phone bar.
  { href: "/legal", labelKey: "account.shell.legal", icon: Scale },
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
  children,
}: {
  variant: "rail" | "bottom";
  unreadCount?: number;
  className?: string;
  /** Role-specific workspaces, rendered in the same list as the buyer destinations. */
  children?: ReactNode;
}) {
  const pathname = usePathname();
  const t = useT();
  const items =
    variant === "bottom" ? ACCOUNT_NAV_ITEMS.filter((item) => item.bottomBar) : ACCOUNT_NAV_ITEMS;

  // Its own component so the desktop rail does not subscribe to a scroll it can never answer for.
  if (variant === "bottom") {
    return <AccountBottomDock items={items} unreadCount={unreadCount} />;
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
              ACCOUNT_NAV_ITEM_CLASS,
              active
                ? "bg-accent-soft text-foreground shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--accent)_32%,transparent)]"
                : "text-muted-foreground hover:bg-surface-muted hover:text-foreground",
            )}
          >
            {active ? (
              <span
                aria-hidden="true"
                className="absolute inset-y-2 start-0 w-[3px] rounded-full bg-accent"
              />
            ) : null}
            <Icon
              className={cn("size-4.5 shrink-0", active ? "text-accent" : "opacity-80")}
              aria-hidden="true"
            />
            <span className="min-w-0 truncate">{t(item.labelKey)}</span>
            {badge > 0 ? (
              <span className="ms-auto rounded-full bg-accent px-1.5 py-0.5 font-mono text-[0.625rem] leading-none text-accent-foreground tabular-nums">
                {badge > 99 ? "99+" : badge}
              </span>
            ) : null}
          </Link>
        );
      })}
      {children}
    </nav>
  );
}

/**
 * The buyer's bar while they are inside their account, where it replaces the marketplace one. It slides
 * away when the buyer scrolls back up through a long list of orders and is there again when they go down,
 * exactly as every other dock in the app does — a buyer bar that only knew how to do that outside the
 * account would read as two different apps.
 */
function AccountBottomDock({
  items,
  unreadCount,
}: {
  items: readonly AccountNavItem[];
  unreadCount: number;
}) {
  const pathname = usePathname();
  const t = useT();
  const tucked = useScrollTuck();

  return (
    <MobileDock
      dockName="account"
      label={t("account.menu")}
      tucked={tucked}
      // Six tabs need the panel's full width: with the usual padding a cell is too narrow
      // for the "Deliveries" caption and the selection pills touch each other. The caption's
      // own padding goes too, so the longest word still fits at 320px.
      className="px-0 [&_span.truncate]:px-0"
    >
      {items.map((item) => (
        <MobileDockTab
          key={item.href}
          href={item.href}
          label={t(item.labelKey)}
          icon={item.icon}
          active={isActive(pathname, item)}
          badge={item.href === "/account/notifications" ? unreadCount : 0}
        />
      ))}
    </MobileDock>
  );
}
