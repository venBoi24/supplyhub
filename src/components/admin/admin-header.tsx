"use client";

import { Bell, LogOut, Search } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { AdminTopNav } from "@/components/admin/admin-top-nav";
import { SignOutButton } from "@/components/auth/sign-out-button";
import {
  MOBILE_PANEL,
  MOBILE_PANEL_DESKTOP_RESET,
  MOBILE_TOP_INSET,
} from "@/components/mobile/mobile-chrome";
import { LanguageSwitcher } from "@/i18n/language-switcher";
import { useI18n } from "@/i18n/client";
import { cn } from "@/lib/utils/cn";

export interface AdminHeaderProps {
  /** The signed-in administrator, shown in the desktop identity cluster only. */
  adminName: string;
  adminEmail: string;
  /**
   * The notification bell, rendered by the layout as a server component so it can read the inbox. Left to
   * the caller because a header that queried the database would be a client component with a database in it.
   * Without it the slot falls back to what it has always been: the audit entry.
   */
  notifications?: ReactNode;
}

/**
 * The admin header, as a component so the mobile half of it can be tested and measured.
 *
 * Desktop renders exactly what the layout used to render inline: a plain bordered row, `px-8 py-3` at
 * `lg`, the wordmark, the product search, then the bell, the language switcher, the account identity
 * and sign out. Nothing about that row changed, and nothing needed to.
 *
 * Mobile is the same floating panel every other role uses: 12px clear of the screen edges, 22px of corner,
 * brand navy at 80% with a hairline and one soft shadow. It is in the page's flow, so it scrolls away with
 * the dashboard instead of riding the viewport, and the ink it hands to its controls is flipped by the
 * `mobile-chrome-panel` marker (see `globals.css`) rather than by a second set of classes here.
 * The search field takes its own full-width row inside the same panel, which is what lets six controls
 * share a 390px line without any of them being dropped.
 *
 * The brand slot is the one place admin reads differently from the rest of the app: below `lg` it is the
 * `S` mark with the ADMIN badge beside it and no wordmark, because the word is what crowded the identity
 * cluster out. At `lg` the wordmark returns and the badge sits after it, exactly as before.
 */
export function AdminHeader({ adminName, adminEmail, notifications }: AdminHeaderProps) {
  const { t } = useI18n();

  return (
    <header className="relative z-40 lg:sticky lg:top-0 lg:border-b lg:bg-surface/80 lg:backdrop-blur">
      <div className={MOBILE_TOP_INSET}>
        <div
          className={cn(
            MOBILE_PANEL,
            "relative flex w-full flex-wrap items-center gap-2 p-2",
            "lg:gap-3 lg:px-8 lg:py-3",
            MOBILE_PANEL_DESKTOP_RESET,
          )}
        >
          <AdminTopNav />

          <Link
            href="/admin"
            className="inline-flex min-w-0 shrink-0 items-center gap-1.5 rounded-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none lg:gap-2"
          >
            <span className="grid size-8 shrink-0 place-items-center rounded-[4px] border border-current font-display text-[0.95rem] font-semibold lg:size-9 lg:text-[1.05rem]">
              S
            </span>
            {/* The phone shows the mark and the role; the wordmark comes back with the desktop row. */}
            <span className="hidden font-display text-[1.2rem] font-semibold tracking-[-0.035em] lg:inline">
              SupplyHub
            </span>
            <span className="rounded-full bg-accent px-2 py-0.5 text-[0.625rem] font-semibold tracking-[0.14em] text-accent-foreground uppercase">
              Admin
            </span>
          </Link>

          <form
            action="/admin/products"
            // `mobile-fields` lifts the field to 16px below `lg` so a phone does not zoom the dashboard
            // when the administrator taps into global search.
            className="mobile-fields order-3 w-full md:order-none md:flex-1"
          >
            <label htmlFor="admin-search" className="sr-only">
              {t("common.search")}
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              {/* A light field sitting on the navy panel, not a sunken one: `--surface` is deliberately
                  left out of the panel's ink flip so the search box and its results stay readable. */}
              <input
                id="admin-search"
                name="q"
                type="search"
                placeholder={t("common.search")}
                className="h-10 w-full rounded-md border border-border bg-surface px-9 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none lg:bg-background"
              />
            </div>
          </form>

          <div className="ml-auto flex flex-wrap items-center justify-end gap-1 lg:gap-2">
            {notifications ?? (
              <Link
                href="/admin/audit"
                aria-label={t("admin.audit")}
                className="grid size-11 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-surface-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none lg:size-10"
              >
                <Bell className="size-5" aria-hidden="true" />
              </Link>
            )}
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
              errorLabel={t("account.signOutFailed")}
              aria-label={t("account.signOut")}
              variant="secondary"
              size="sm"
              // A 44px icon target on a phone; the same labelled small button as always on desktop.
              // `lg:h-9 lg:w-auto` rather than `lg:size-auto`, because the 36px height came from the size
              // prop and a bare auto would let the button collapse to line height. The label is silenced
              // with a real `0px` font size — `text-[0]` is not a length Tailwind recognises, so it
              // compiles to nothing and the words "Sign out" were measured running past the panel edge.
              // The secondary chip is already a light surface, so only its ink needs lifting off the
              // navy panel — and back to the page's own foreground at `lg`, where the row never changed.
              className="size-11 shrink-0 gap-0 px-0 text-[0px] text-primary lg:h-9 lg:w-auto lg:gap-2 lg:px-3.5 lg:text-sm lg:text-foreground"
              icon={<LogOut className="size-4" aria-hidden="true" />}
            />
          </div>
        </div>
      </div>
    </header>
  );
}
