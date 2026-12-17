import { LogOut } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Suspense } from "react";

import { SignOutButton } from "@/components/auth/sign-out-button";
import {
  CourierNotificationBell,
  CourierNotificationBellSkeleton,
} from "@/components/delivery/courier-notification-bell";
import {
  MOBILE_PANEL,
  MOBILE_PANEL_DESKTOP_RESET,
  MOBILE_TOP_INSET,
} from "@/components/mobile/mobile-chrome";
import { LanguageSwitcher } from "@/i18n/language-switcher";
import { getServerI18n } from "@/i18n/server";
import { cn } from "@/lib/utils/cn";
import { getSessionActor } from "@/server/auth/session";

/**
 * The application-experience frame: a calm, focused surface for someone who has not been approved
 * yet. It deliberately carries no workspace dock, so primary operational destinations never appear
 * before an administrator opens them.
 */
export async function CourierApplicationShell({ children }: { children: ReactNode }) {
  const [{ t }, actor] = await Promise.all([getServerI18n(), getSessionActor()]);

  return (
    <div className="courier-app min-h-dvh bg-background text-foreground">
      <header className="relative z-40 lg:sticky lg:top-0 lg:border-b lg:border-border/60 lg:bg-background/80 lg:backdrop-blur-xl">
        <div className={MOBILE_TOP_INSET}>
          <div
            className={cn(
              MOBILE_PANEL,
              "mx-auto flex min-h-16 w-full max-w-[1080px] flex-nowrap items-center gap-3 px-2 sm:px-4 lg:px-6",
              MOBILE_PANEL_DESKTOP_RESET,
            )}
          >
            <Link
              href={actor ? "/courier" : "/"}
              aria-label={t("delivery.nav.homeAria")}
              className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent font-display text-base font-bold text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
            >
              S
            </Link>
            <div className="min-w-0">
              <p className="truncate text-[0.8125rem] leading-tight font-semibold tracking-[-0.01em]">
                SupplyHub
              </p>
              <p className="truncate text-[0.625rem] leading-tight text-muted-foreground">
                {t("delivery.nav.courierApplication")}
              </p>
            </div>
            <div className="ml-auto flex items-center justify-end gap-1.5">
              {actor?.role === "COURIER" ? (
                <Suspense fallback={<CourierNotificationBellSkeleton />}>
                  <CourierNotificationBell
                    userId={actor.id}
                    className="shrink-0 rounded-lg bg-surface-muted/60"
                  />
                </Suspense>
              ) : null}
              <LanguageSwitcher compact />
              {actor ? (
                <>
                  {actor.role === "COURIER" ? (
                    <Link
                      href="/courier"
                      className="hidden min-h-11 items-center rounded-md px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-surface-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:inline-flex"
                    >
                      {t("delivery.courierApp.application.statusLink")}
                    </Link>
                  ) : null}
                  <SignOutButton
                    label={t("account.signOut")}
                    pendingLabel={t("account.signingOut")}
                    errorLabel={t("account.signOutFailed")}
                    variant="secondary"
                    size="sm"
                    className="text-foreground"
                    icon={<LogOut className="size-4" aria-hidden="true" />}
                  />
                </>
              ) : (
                <Link
                  href="/sign-in?next=%2Fcourier%2Fregister"
                  className="inline-flex min-h-11 items-center rounded-md px-3 text-xs font-medium text-foreground transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  {t("delivery.nav.signIn")}
                </Link>
              )}
            </div>
          </div>
        </div>
      </header>

      <main
        id="main"
        className="mobile-fields mx-auto w-full max-w-[1080px] px-4 py-6 sm:px-6 sm:py-10"
      >
        {children}
      </main>
    </div>
  );
}
