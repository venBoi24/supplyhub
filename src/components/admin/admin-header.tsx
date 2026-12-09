"use client";

import { Bell, LogOut, Search } from "lucide-react";
import Link from "next/link";

import { ADMIN_NAV_GLASS, ADMIN_NAV_GLASS_HIGHLIGHT } from "@/components/admin/admin-sidebar";
import { AdminTopNav } from "@/components/admin/admin-top-nav";
import { useScrollChromeHidden } from "@/components/admin/use-scroll-chrome";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { LanguageSwitcher } from "@/i18n/language-switcher";
import { useI18n } from "@/i18n/client";
import { cn } from "@/lib/utils/cn";

export interface AdminHeaderProps {
  /** The signed-in administrator, shown in the desktop identity cluster only. */
  adminName: string;
  adminEmail: string;
}

/**
 * The admin header, as a component so the mobile half of it can be tested and measured.
 *
 * Desktop renders exactly what the layout used to render inline: a plain bordered row, `px-8 py-3` at
 * `lg`, the wordmark, the product search, then the bell, the language switcher, the account identity
 * and sign out. Nothing about that row changed, and nothing needed to.
 *
 * Mobile is a different object. The row floats: 12px clear of the screen edges, 24px of corner, and
 * the same glass as the navigation rail and the bottom bar. It gets there without a single desktop
 * reset, because the surface is a decoration layer that simply stops existing at `lg` — the row keeps
 * its own box model and the panel is painted behind it. That is also why the wordmark survives: the
 * crowding on a phone was never the brand, it was six controls sharing one 390px line, so the search
 * field takes its own full-width row inside the same panel and sign out becomes a 44px icon target.
 *
 * Below `lg` the bar is pinned with `position: fixed` rather than `sticky`, and it does not ride the page:
 * it is a chrome layer the content scrolls under, not an element that has to be caught on its way out of
 * view. `fixed` takes it out of the flow, so the shell reserves its height through `.admin-shell` in
 * `globals.css`, and `top` carries the display's own safe-area inset so the panel clears a notch instead of
 * sliding under it. At `lg` the positioning reverts to exactly the `sticky` row that was here before, and
 * `left`/`right` go back to `auto` because those offsets mean something different once an element is sticky.
 *
 * Stepping aside is the other half of being pinned. Away from the top of the page the bar is lifted out of
 * the viewport by `data-chrome="hidden"` (see the chrome block in `globals.css`) so the dashboard gets the
 * screen to itself; at the top it is back with every control it always had. The move belongs to the panel
 * and never to the pinned box, and the box keeps its own box in either state — that is what makes it a
 * slide rather than a reflow. Desktop never asks the question: `useScrollChromeHidden` answers `false` at
 * `lg` and above, where this row is sticky and in the flow.
 */
export function AdminHeader({ adminName, adminEmail }: AdminHeaderProps) {
  const { t } = useI18n();
  const chromeHidden = useScrollChromeHidden();

  return (
    <header
      data-chrome={chromeHidden ? "hidden" : undefined}
      className="admin-top-chrome fixed top-[env(safe-area-inset-top)] right-0 left-0 z-40 px-3 pt-3 lg:sticky lg:top-0 lg:right-auto lg:left-auto lg:border-b lg:bg-surface/80 lg:px-0 lg:pt-0 lg:backdrop-blur"
    >
      <div className="admin-chrome-panel relative flex w-full flex-wrap items-center gap-2 rounded-[24px] p-2 lg:gap-3 lg:px-8 lg:py-3">
        {/*
          The floating panel itself, and it is decoration only: absolutely positioned behind the row
          (`-z-10`, inside the header's own stacking context) and never an ancestor of the controls, so
          the desktop row is untouched and `lg:hidden` is the entire responsive story. The highlight is
          a layer inside the surface rather than a second class list on it, because merging the two
          through `cn()` makes the later radius and the later shadow win — the panel would lose the
          corner it is supposed to show and the soft shadow that lifts it off the page.
        */}
        <span
          aria-hidden="true"
          className={cn("pointer-events-none absolute inset-0 -z-10 lg:hidden", ADMIN_NAV_GLASS)}
        >
          <span className={ADMIN_NAV_GLASS_HIGHLIGHT} />
        </span>

        <AdminTopNav />

        {/* A phone has 350px of row to spend on six objects, so the brand takes the seller bar's
            smaller mark and wordmark here and returns to the desktop sizes at `lg`. Without that the
            identity cluster cannot fit beside the wordmark, flex-wrap drops it onto a third line, and
            the panel becomes a 160px block that eats a quarter of a 667px screen. */}
        <Link
          href="/admin"
          className="inline-flex min-w-0 shrink-0 items-center gap-1.5 rounded-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none lg:gap-2"
        >
          <span className="grid size-8 shrink-0 place-items-center rounded-[4px] border border-current font-display text-[0.95rem] font-semibold lg:size-9 lg:text-[1.05rem]">
            S
          </span>
          <span className="font-display text-[1.05rem] font-semibold tracking-[-0.035em] lg:text-[1.2rem]">
            SupplyHub
          </span>
          <span className="hidden rounded-full bg-accent px-2 py-0.5 text-[0.625rem] font-semibold tracking-[0.14em] text-accent-foreground uppercase sm:inline">
            Admin
          </span>
        </Link>

        <form action="/admin/products" className="order-3 w-full md:order-none md:flex-1">
          <label htmlFor="admin-search" className="sr-only">
            {t("common.search")}
          </label>
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              id="admin-search"
              name="q"
              type="search"
              placeholder={t("common.search")}
              className="h-10 w-full rounded-md border border-border bg-background px-9 text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            />
          </div>
        </form>

        <div className="ml-auto flex flex-wrap items-center justify-end gap-1 lg:gap-2">
          <Link
            href="/admin/audit"
            aria-label={t("admin.audit")}
            className="grid size-11 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-surface-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none lg:size-10"
          >
            <Bell className="size-5" aria-hidden="true" />
          </Link>
          <LanguageSwitcher compact />
          <div className="hidden items-center gap-3 sm:flex">
            <div className="min-w-0 text-right">
              <p className="truncate text-sm font-medium text-foreground">{adminName}</p>
              <p className="truncate text-xs text-muted-foreground">{adminEmail}</p>
            </div>
          </div>
          <SignOutButton
            label={t("account.signOut")}
            pendingLabel={t("account.signingOut")}
            aria-label={t("account.signOut")}
            variant="secondary"
            size="sm"
            // A 44px icon target on a phone; the same labelled small button as always on desktop.
            // `lg:h-9 lg:w-auto` rather than `lg:size-auto`, because the 36px height came from the size
            // prop and a bare auto would let the button collapse to line height. The label is silenced
            // with a real `0px` font size — `text-[0]` is not a length Tailwind recognises, so it
            // compiles to nothing and the words "Sign out" were measured running past the panel edge.
            className="size-11 shrink-0 gap-0 px-0 text-[0px] lg:h-9 lg:w-auto lg:gap-2 lg:px-3.5 lg:text-sm"
            icon={<LogOut className="size-4" aria-hidden="true" />}
          />
        </div>
      </div>
    </header>
  );
}
