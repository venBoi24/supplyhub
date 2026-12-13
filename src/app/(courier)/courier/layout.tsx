import { LogOut } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { CourierBottomNav } from "@/components/delivery/courier-bottom-nav";
import { courierTabsForRole } from "@/components/delivery/courier-tabs";
import { RoleNav, type RoleNavItem } from "@/components/delivery/role-nav";
import {
  MOBILE_PANEL,
  MOBILE_PANEL_DESKTOP_RESET,
  MOBILE_TOP_INSET,
} from "@/components/mobile/mobile-chrome";
import { Button } from "@/components/ui/button";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { LanguageSwitcher } from "@/i18n/language-switcher";
import { getServerI18n } from "@/i18n/server";
import { cn } from "@/lib/utils/cn";
import { getSessionActor } from "@/server/auth/session";

export default async function DeliveryRoleLayout({ children }: { children: ReactNode }) {
  const [actor, { t }] = await Promise.all([getSessionActor(), getServerI18n()]);

  const isCourier = actor?.role === "COURIER";
  const isCompany = actor?.role === "DELIVERY_COMPANY";

  // One list, read by the desktop strip here and by the mobile dock below; the role decides which of the
  // two delivery lists it is, and an actor with no delivery role gets neither.
  const items: RoleNavItem[] = courierTabsForRole(actor?.role).map((tab) => ({
    href: tab.href,
    label: t(tab.labelKey),
    exact: tab.exact,
  }));

  const roleLabel = isCompany
    ? t("delivery.nav.company")
    : isCourier
      ? t("delivery.nav.courier")
      : t("delivery.nav.delivery");

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      {/* Below `lg` the courier row is the same floating navy panel as the storefront, studio and admin
          bars: inset from the edges and in the page's flow, so it scrolls away. The desktop row keeps its
          sticky bordered surface. */}
      <header className="relative z-40 lg:sticky lg:top-0 lg:border-b lg:border-border lg:bg-surface">
        <div className={MOBILE_TOP_INSET}>
          <div
            className={cn(
              MOBILE_PANEL,
              "mx-auto flex min-h-16 w-full max-w-[1180px] flex-nowrap items-center gap-3 px-2",
              "sm:px-4 lg:flex-wrap lg:px-6",
              MOBILE_PANEL_DESKTOP_RESET,
            )}
          >
            <Link
              href="/"
              aria-label={t("delivery.nav.homeAria")}
              className="inline-flex shrink-0 items-center justify-center rounded-[4px] border border-current px-2 py-1 font-display text-[1.05rem] font-semibold focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none lg:ring-offset-surface"
            >
              S
            </Link>

            <div className="min-w-0">
              <p className="truncate text-[0.8125rem] leading-tight font-semibold tracking-[-0.01em]">
                SupplyHub
              </p>
              <p className="truncate text-[0.625rem] leading-tight text-muted-foreground">
                {roleLabel}
              </p>
            </div>

            <div className="ml-auto flex items-center justify-end gap-2">
              <LanguageSwitcher compact />
              {actor ? (
                <>
                  <div className="hidden min-w-0 text-right sm:block">
                    <p className="truncate text-xs font-medium">{actor.name}</p>
                    <p className="truncate text-[0.6875rem] text-muted-foreground">{actor.email}</p>
                  </div>
                  <SignOutButton
                    label={t("account.signOut")}
                    pendingLabel={t("account.signingOut")}
                    variant="secondary"
                    size="sm"
                    // The secondary chip is a light surface on the navy panel below `lg`, so its ink
                    // must be lifted there and returns to the page foreground on the light desktop row.
                    className="text-primary lg:text-foreground"
                    icon={<LogOut className="size-4" aria-hidden="true" />}
                  />
                </>
              ) : (
                <Button asChild size="sm">
                  <Link href="/sign-in?next=%2Fcourier">{t("delivery.nav.signIn")}</Link>
                </Button>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* The destinations live in the floating dock below `lg`; the strip is the desktop shape of the
          same list, so a phone never gets two copies of the same four places. */}
      {items.length > 0 ? (
        <div className="hidden lg:block">
          <RoleNav items={items} ariaLabel={t("delivery.nav.aria")} />
        </div>
      ) : null}

      <main id="main" className="courier-bottom-nav-clearance flex-1">
        {/* A courier works on a phone, so every field below `lg` — the registration steps, an
            identity capture, a delivery note — is held at 16px instead of letting iOS zoom the page
            sideways the moment someone focuses it. Same hook the auth frame and the seller
            onboarding steps use; the viewport itself stays pinch-zoomable. */}
        <div className="mobile-fields mx-auto w-full max-w-[1180px] px-4 py-6 sm:px-6 sm:py-8">
          {children}
        </div>
      </main>

      <CourierBottomNav role={actor?.role ?? null} />
    </div>
  );
}
