"use client";

import { LogOut, Store } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { SignOutButton } from "@/components/auth/sign-out-button";
import {
  isStudioTabActive,
  studioShopProfileTab,
  studioSidebarTabs,
} from "@/components/vendor/studio-tabs";
import {
  STUDIO_CHROME_GLASS,
  STUDIO_CHROME_GLASS_HIGHLIGHT,
} from "@/components/vendor/studio-glass";
import { LanguageSwitcher } from "@/i18n/language-switcher";
import { useI18n } from "@/i18n/client";
import { cn } from "@/lib/utils/cn";
import type { StudioShopStatus } from "@/features/vendors/studio-trading-status";

const LAMP_TONE: Record<StudioShopStatus["tone"], string> = {
  success: "bg-success",
  info: "bg-info",
  warning: "bg-warning",
  danger: "bg-danger",
};

export interface StudioShopPlate {
  name: string;
  monogram: string;
  slug: string | null;
  email: string;
}

/**
 * The floating rail, built from the same glass arithmetic as the courier workspace and the admin console:
 * an inset rounded panel that never touches the viewport edge, so its corners are visible; sticky, so it
 * holds still while a long order list scrolls; and internally scrollable, so eight destinations survive a
 * short laptop without the rail growing past the screen.
 *
 * The rail paints that panel in the courier workspace's dark navy glass. The palette is scoped to this element
 * and the studio header in `globals.css` rather than repeated as hexes on each class here, so the phone dock and
 * the pages beside the rail stay adaptive, and the chrome's whole colour system changes in one place.
 */
export function StudioWorkspaceSidebar({
  shop,
  shopStatus,
}: {
  shop: StudioShopPlate;
  shopStatus: StudioShopStatus;
}) {
  const pathname = usePathname();
  const { t } = useI18n();

  const lamp = (
    <span className="flex min-w-0 items-center gap-2">
      <span
        aria-hidden="true"
        className={cn("size-2 shrink-0 rounded-full", LAMP_TONE[shopStatus.tone])}
      />
      <span className="min-w-0 truncate text-[0.6875rem] font-medium tracking-[0.12em] text-muted-foreground uppercase 2xl:text-xs">
        {t(shopStatus.labelKey)}
      </span>
    </span>
  );

  return (
    <aside
      data-studio-chrome="rail"
      className="hidden w-[clamp(260px,17.5vw,304px)] shrink-0 p-3 pr-1 lg:sticky lg:top-0 lg:block lg:h-dvh lg:max-h-dvh"
    >
      <div
        className={cn("relative flex h-full min-h-0 flex-col overflow-hidden", STUDIO_CHROME_GLASS)}
      >
        <span aria-hidden="true" className={STUDIO_CHROME_GLASS_HIGHLIGHT} />

        {/* The plate is the shop, not the platform: the first thing a seller reads is whose store this is
            and whether it is allowed to trade today. */}
        <div className="relative flex min-h-16 shrink-0 items-center gap-3 border-b border-border/50 px-4 py-3.5 2xl:min-h-[4.5rem] 2xl:px-5">
          <Link
            href="/vendor"
            aria-label={t("studio.studioHomeAria")}
            className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent font-display text-lg font-bold text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none 2xl:size-11 2xl:text-xl"
          >
            <span className="truncate">{shop.monogram}</span>
          </Link>
          <div className="min-w-0 flex-1">
            <p className="truncate font-display text-base leading-tight font-semibold tracking-[-0.02em] 2xl:text-[1.0625rem]">
              {shop.name}
            </p>
            {shopStatus.href ? (
              <Link
                href={shopStatus.href}
                className="mt-1 inline-flex max-w-full min-w-0 items-center rounded-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                {lamp}
              </Link>
            ) : (
              <span className="mt-1 flex min-w-0">{lamp}</span>
            )}
          </div>
        </div>

        <nav
          aria-label={t("studio.nav.aria")}
          className="relative flex min-h-0 flex-1 [scrollbar-width:thin] flex-col overflow-y-auto overscroll-contain p-2.5 xl:p-3 2xl:p-3.5"
        >
          <ul className="flex flex-1 flex-col justify-evenly gap-1.5 py-1 2xl:gap-2">
            {studioSidebarTabs.map((tab) => {
              const active = isStudioTabActive(pathname, tab);
              const Icon = tab.icon;
              return (
                <li key={tab.href} className="shrink-0">
                  <Link
                    href={tab.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "relative flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                      "[@media(max-height:740px)]:min-h-9 [@media(max-height:740px)]:text-[0.78125rem]",
                      "2xl:min-h-12 2xl:px-4 2xl:text-[0.9375rem]",
                      "min-[1920px]:min-h-[3.25rem] min-[1920px]:text-base",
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
                      className={cn(
                        "size-4.5 shrink-0 2xl:size-5",
                        active ? "text-accent" : "opacity-80",
                      )}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 truncate leading-tight">{t(tab.labelKey)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="relative shrink-0 space-y-3 border-t border-border/50 p-3 2xl:p-4">
          <Link
            href={studioShopProfileTab.href}
            className={cn(
              "flex items-center gap-3 rounded-[1rem] border border-border/60 bg-surface-sunken/40 p-3 text-left transition-colors hover:bg-surface-muted",
              "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
            )}
          >
            <span
              aria-hidden="true"
              className="grid size-9 shrink-0 place-items-center rounded-full bg-accent text-xs font-bold text-accent-foreground"
            >
              {shop.monogram}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-semibold">
                {t(studioShopProfileTab.labelKey)}
              </span>
              <span className="block truncate text-[0.6875rem] text-muted-foreground">
                {shop.email}
              </span>
            </span>
          </Link>

          {shop.slug ? (
            <Link
              href={`/vendors/${shop.slug}`}
              className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-surface-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <Store className="size-4.5 shrink-0 opacity-80" aria-hidden="true" />
              {t("studio.viewStorefront")}
            </Link>
          ) : null}

          <div className="flex items-center justify-between gap-2">
            <LanguageSwitcher compact />
            <SignOutButton
              label={t("account.signOut")}
              pendingLabel={t("account.signingOut")}
              errorLabel={t("account.signOutFailed")}
              variant="secondary"
              size="sm"
              className="text-foreground"
              icon={<LogOut className="size-4" aria-hidden="true" />}
            />
          </div>
        </div>
      </div>
    </aside>
  );
}
