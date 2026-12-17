"use client";

import { LogOut } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { SignOutButton } from "@/components/auth/sign-out-button";
import { courierSidebarTabs, isCourierTabActive } from "@/components/delivery/courier-tabs";
import { courierHeaderInitials } from "@/components/delivery/courier-ui";
import { LanguageSwitcher } from "@/i18n/language-switcher";
import { useI18n } from "@/i18n/client";
import { cn } from "@/lib/utils/cn";

/**
 * The floating rail, built from the same glass arithmetic as the admin console: an inset rounded panel
 * that never touches the viewport edges, so its corners are visible, sticky so it stays put while a long
 * delivery list scrolls inside its own frame. `supports-` keeps it more solid where blur is unavailable.
 */
const COURIER_NAV_GLASS = cn(
  "rounded-[24px] border border-border/70",
  "bg-surface/85 supports-[backdrop-filter]:bg-surface/70 backdrop-blur-xl",
  "shadow-[0_24px_60px_-34px_rgb(2_6_23/0.9),0_2px_10px_-6px_rgb(2_6_23/0.55)]",
);

/** Light enters the top edge, which is what makes the panel read as glass rather than as paint. */
const COURIER_NAV_GLASS_HIGHLIGHT =
  "pointer-events-none absolute inset-0 rounded-[inherit] bg-[linear-gradient(152deg,rgb(255_255_255/0.1),rgb(255_255_255/0.04)_28%,transparent_58%)] shadow-[inset_0_1px_0_rgb(255_255_255/0.1)]";

export function CourierWorkspaceSidebar({
  actor,
  status,
}: {
  actor: { name: string; email: string };
  status?: ReactNode;
}) {
  const pathname = usePathname();
  const { t } = useI18n();

  return (
    <aside className="hidden w-[clamp(260px,17.5vw,304px)] shrink-0 p-3 pr-1 lg:sticky lg:top-0 lg:block lg:h-dvh">
      <div
        className={cn("relative flex h-full min-h-0 flex-col overflow-hidden", COURIER_NAV_GLASS)}
      >
        <span aria-hidden="true" className={COURIER_NAV_GLASS_HIGHLIGHT} />

        <div className="relative flex min-h-16 shrink-0 items-center gap-3 border-b border-border/50 px-4 py-3.5 2xl:min-h-[4.5rem] 2xl:px-5">
          <Link
            href="/courier"
            aria-label={t("delivery.nav.homeAria")}
            className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent font-display text-lg font-bold text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none 2xl:size-11 2xl:text-xl"
          >
            S
          </Link>
          <div className="min-w-0">
            <p className="font-display text-base leading-tight font-semibold tracking-[-0.02em] 2xl:text-[1.0625rem]">
              SupplyHub
            </p>
            <p className="text-[0.6875rem] tracking-[0.12em] text-muted-foreground uppercase 2xl:text-xs">
              {t("delivery.nav.courierWorkspace")}
            </p>
          </div>
        </div>

        <nav
          aria-label={t("delivery.nav.aria")}
          className="relative flex min-h-0 flex-1 [scrollbar-width:thin] flex-col overflow-y-auto overscroll-contain p-2.5 xl:p-3 2xl:p-3.5"
        >
          <ul className="flex flex-1 flex-col justify-evenly gap-1.5 2xl:gap-2">
            {courierSidebarTabs.map((tab) => {
              const active = isCourierTabActive(pathname, tab);
              const Icon = tab.icon;
              return (
                <li key={tab.href} className="shrink-0">
                  <Link
                    href={tab.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "relative flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                      "2xl:min-h-12 2xl:px-4 2xl:text-[0.9375rem]",
                      "min-[1920px]:min-h-[3.25rem] min-[1920px]:text-base",
                      active
                        ? "bg-accent-soft text-foreground shadow-[inset_0_0_0_1px_rgb(139_92_246/0.32)]"
                        : "text-muted-foreground hover:bg-surface-muted hover:text-foreground",
                    )}
                  >
                    {active ? (
                      <span
                        aria-hidden="true"
                        className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-accent"
                      />
                    ) : null}
                    <Icon
                      className={cn(
                        "size-4.5 shrink-0 2xl:size-5",
                        active ? "text-accent" : "opacity-80",
                      )}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 leading-tight">{t(tab.labelKey)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="relative shrink-0 space-y-3 border-t border-border/50 p-3 2xl:p-4">
          <Link
            href="/courier/settings/account"
            className={cn(
              "flex items-center gap-3 p-3 text-left transition-colors hover:bg-surface-muted",
              "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
              "rounded-[1rem] border border-border/60 bg-surface-sunken/40",
            )}
          >
            <span
              aria-hidden="true"
              className="grid size-9 shrink-0 place-items-center rounded-full bg-accent text-xs font-bold text-accent-foreground"
            >
              {courierHeaderInitials(actor.name)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-semibold">{actor.name}</span>
              <span className="block truncate text-[0.6875rem] text-muted-foreground">
                {actor.email}
              </span>
            </span>
          </Link>
          {status}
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
