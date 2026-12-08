"use client";

import {
  Bell,
  Ellipsis,
  Heart,
  House,
  LogOut,
  Package,
  Settings,
  ShoppingCart,
  Store,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { useI18n } from "@/i18n/client";
import { cn } from "@/lib/utils/cn";

export interface BottomNavViewProps {
  cartCount: number;
  accountHref: string;
  accountLabel: string;
  /** Drives the More sheet: a guest is sent to sign-in instead of an empty account page. */
  signedIn: boolean;
}

interface NavTab {
  href: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
  badge: number;
}

/**
 * The marketplace bar carries the four places a shopper uses constantly, and everything
 * account-shaped — saved items, alerts, deliveries, settings, signing out — is collected
 * under a single More sheet so the row stays five comfortable targets even at 320px.
 * The catalog itself is reachable from Home and the header menu, which is why the old
 * "Shop" tab gave up its slot.
 */
export function BottomNavView({
  cartCount,
  accountHref,
  accountLabel,
  signedIn,
}: BottomNavViewProps) {
  const pathname = usePathname();
  const { t } = useI18n();
  const [moreOpen, setMoreOpen] = useState(false);

  // Account routes bring their own bar (Home, Wishlist, Orders, Cart, Settings), so the
  // marketplace tabs stand down instead of stacking two fixed bars on a phone.
  if (pathname.startsWith("/account")) {
    return null;
  }

  /** A guest tapping an account destination finishes where they started, after signing in. */
  const destination = (href: string) =>
    signedIn ? href : `/sign-in?next=${encodeURIComponent(href)}`;

  const tabs: NavTab[] = [
    { href: "/", label: t("bottomNav.home"), icon: House, active: pathname === "/", badge: 0 },
    {
      href: "/vendors",
      label: t("bottomNav.studios"),
      icon: Store,
      active: pathname.startsWith("/vendors"),
      badge: 0,
    },
    {
      href: "/cart",
      label: t("bottomNav.cart"),
      icon: ShoppingCart,
      active: pathname === "/cart" || pathname.startsWith("/checkout"),
      badge: cartCount,
    },
    {
      href: accountHref,
      label: accountLabel,
      icon: UserRound,
      active:
        pathname.startsWith("/orders") ||
        pathname.startsWith("/sign-in") ||
        pathname.startsWith("/sign-up"),
      badge: 0,
    },
  ];

  const moreLinks = [
    { href: destination("/account"), label: t("account.account"), icon: UserRound },
    { href: destination("/account/wishlist"), label: t("account.shell.wishlist"), icon: Heart },
    {
      href: destination("/account/notifications"),
      label: t("account.shell.notifications"),
      icon: Bell,
    },
    {
      href: destination("/account/deliveries"),
      label: t("account.shell.deliveries"),
      icon: Package,
    },
    {
      href: destination("/account/settings"),
      label: t("account.shell.settings"),
      icon: Settings,
    },
  ];

  return (
    <nav
      aria-label={t("bottomNav.quick")}
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md supports-[backdrop-filter]:bg-background/85 lg:hidden"
    >
      <div className="mx-auto flex h-16 max-w-lg items-stretch justify-between px-2">
        {tabs.map((tab) => (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={tab.active ? "page" : undefined}
            className="group flex flex-1 flex-col items-center justify-center gap-1 rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
          >
            <TabIcon icon={tab.icon} active={tab.active} badge={tab.badge} />
            <TabLabel label={tab.label} active={tab.active} />
          </Link>
        ))}

        <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
          <SheetTrigger asChild>
            <button
              type="button"
              className="group flex flex-1 flex-col items-center justify-center gap-1 rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
            >
              <TabIcon icon={Ellipsis} active={moreOpen} badge={0} />
              <TabLabel label={t("bottomNav.more")} active={moreOpen} />
            </button>
          </SheetTrigger>
          <SheetContent side="bottom" className="gap-0 p-0">
            {/* The grabber is decoration; the close button and Escape carry the affordance. */}
            <span
              aria-hidden="true"
              className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-border-strong"
            />
            <div className="px-5 pt-3 pr-14 pb-2">
              <SheetTitle className="text-lg">{t("bottomNav.more")}</SheetTitle>
              <SheetDescription className="mt-1 text-xs leading-5">
                {t("bottomNav.moreDescription")}
              </SheetDescription>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
              <ul className="grid gap-1">
                {moreLinks.map((link) => (
                  <li key={link.label}>
                    <SheetClose asChild>
                      <Link
                        href={link.href}
                        className="inline-flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
                      >
                        <link.icon
                          className="size-4 shrink-0 text-muted-foreground"
                          aria-hidden="true"
                        />
                        <span className="min-w-0 truncate">{link.label}</span>
                      </Link>
                    </SheetClose>
                  </li>
                ))}
              </ul>

              <div className="my-2 border-t border-border" />

              {signedIn ? (
                // A real form submit, not an imperative action call: the sheet stays mounted and the
                // row reads "Signing out…" while the request runs, and the navigation away is what
                // closes it.
                <SignOutButton
                  label={t("account.signOut")}
                  pendingLabel={t("account.signingOut")}
                  variant="ghost"
                  icon={
                    <LogOut className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  }
                  className="inline-flex min-h-11 w-full justify-start gap-3 px-3 text-sm font-medium"
                />
              ) : (
                <SheetClose asChild>
                  <Link
                    href="/sign-in"
                    className="inline-flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
                  >
                    <UserRound
                      className="size-4 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                    {t("account.signIn")}
                  </Link>
                </SheetClose>
              )}
            </div>
          </SheetContent>
        </Sheet>
      </div>
    </nav>
  );
}

function TabIcon({
  icon: Icon,
  active,
  badge,
}: {
  icon: LucideIcon;
  active: boolean;
  badge: number;
}) {
  return (
    <span
      className={cn(
        "relative grid h-7 w-12 place-items-center rounded-full transition-colors",
        active
          ? "bg-accent-soft text-accent"
          : "text-muted-foreground group-hover:bg-surface-muted group-hover:text-foreground",
      )}
    >
      <Icon className="size-5" aria-hidden="true" />
      {badge > 0 ? (
        <span
          aria-hidden="true"
          className="absolute -top-1 right-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-accent px-1 font-mono text-[0.5625rem] leading-none text-accent-foreground"
        >
          {badge > 99 ? "99+" : badge}
        </span>
      ) : null}
    </span>
  );
}

function TabLabel({ label, active }: { label: string; active: boolean }) {
  return (
    <span
      className={cn(
        "w-full truncate px-1 text-center text-[0.625rem] leading-none tracking-[0.01em]",
        active ? "font-semibold text-accent" : "font-medium text-muted-foreground",
      )}
    >
      {label}
    </span>
  );
}
