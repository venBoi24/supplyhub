import { Bell } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import type { ReactNode } from "react";

import { SignOutButton } from "@/components/auth/sign-out-button";
import { CourierBottomNav } from "@/components/delivery/courier-bottom-nav";
import { CourierSidebarStatus } from "@/components/delivery/courier-sidebar-status";
import {
  CourierWorkspaceHeader,
  CourierWorkspaceHeaderSkeleton,
} from "@/components/delivery/courier-workspace-header";
import { CourierWorkspaceSidebar } from "@/components/delivery/courier-workspace-sidebar";
import {
  MOBILE_PANEL,
  MOBILE_PANEL_DESKTOP_RESET,
  MOBILE_TOP_INSET,
} from "@/components/mobile/mobile-chrome";
import { LanguageSwitcher } from "@/i18n/language-switcher";
import { getServerI18n } from "@/i18n/server";
import { cn } from "@/lib/utils/cn";

/**
 * The approved courier's operational frame: a floating rounded rail inset from the viewport edges at
 * `lg`, a header row that says where the courier is and what stands unread, and below `lg` the shared
 * floating dock painted by the mobile chrome. Every destination in the rail is a page of its own.
 *
 * The header reads the stored profile and inbox, so it is streamed behind `Suspense` — the delivery
 * page itself never waits on those two queries.
 */
export async function CourierWorkspaceShell({
  actor,
  children,
}: {
  actor: { id: string; name: string; email: string };
  children: ReactNode;
}) {
  const { t } = await getServerI18n();

  return (
    <div className="courier-app min-h-dvh bg-background text-foreground">
      <header className="relative z-40 lg:hidden">
        <div className={MOBILE_TOP_INSET}>
          <div
            className={cn(
              MOBILE_PANEL,
              "mx-auto flex min-h-16 w-full max-w-[1180px] flex-nowrap items-center gap-3 px-2 sm:px-4",
              MOBILE_PANEL_DESKTOP_RESET,
            )}
          >
            <Link
              href="/courier"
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
                {t("delivery.nav.courier")}
              </p>
            </div>
            <div className="ml-auto flex items-center justify-end gap-1.5">
              <Link
                href="/courier/notifications"
                aria-label={t("delivery.nav.notifications")}
                className="grid size-9 shrink-0 place-items-center rounded-lg border border-border/70 bg-surface-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                {/* The unread count belongs to the database, not this frame, so the phone shows the
                    destination without a number it cannot verify here. */}
                <Bell className="size-4" aria-hidden="true" />
              </Link>
              <LanguageSwitcher compact />
              <SignOutButton
                label={t("account.signOut")}
                pendingLabel={t("account.signingOut")}
                variant="secondary"
                size="sm"
                className="text-foreground"
              />
            </div>
          </div>
        </div>
      </header>

      <div className="lg:flex lg:items-start">
        <CourierWorkspaceSidebar
          actor={{ name: actor.name, email: actor.email }}
          status={
            <Suspense fallback={<span aria-hidden="true" className="block h-4 px-1" />}>
              <CourierSidebarStatus userId={actor.id} />
            </Suspense>
          }
        />

        <div className="flex min-w-0 flex-1 flex-col lg:p-3 lg:pl-2">
          <Suspense fallback={<CourierWorkspaceHeaderSkeleton />}>
            <CourierWorkspaceHeader actor={actor} />
          </Suspense>

          <main id="main" className="courier-bottom-nav-clearance mobile-fields flex-1">
            <div className="courier-rise mx-auto w-full max-w-[1180px] px-4 py-6 sm:px-6 sm:py-8 lg:px-4 lg:pt-1 lg:pb-10">
              {children}
            </div>
          </main>
        </div>
      </div>

      <CourierBottomNav role="COURIER" />
    </div>
  );
}
