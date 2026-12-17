import Link from "next/link";
import { Suspense } from "react";
import type { ReactNode } from "react";

import { SignOutButton } from "@/components/auth/sign-out-button";
import {
  MOBILE_PANEL,
  MOBILE_PANEL_DESKTOP_RESET,
  MOBILE_TOP_INSET,
} from "@/components/mobile/mobile-chrome";
import { StudioBottomNav } from "@/components/vendor/studio-bottom-nav";
import {
  StudioNotificationsMenu,
  StudioNotificationsMenuSkeleton,
} from "@/components/vendor/studio-notifications";
import {
  StudioWorkspaceHeader,
  StudioWorkspaceHeaderSkeleton,
} from "@/components/vendor/studio-workspace-header";
import {
  StudioWorkspaceSidebar,
  type StudioShopPlate,
} from "@/components/vendor/studio-workspace-sidebar";
import { LanguageSwitcher } from "@/i18n/language-switcher";
import { getServerI18n } from "@/i18n/server";
import { cn } from "@/lib/utils/cn";
import type { StudioShopStatus } from "@/features/vendors/studio-trading-status";

export interface StudioShellProps {
  shop: StudioShopPlate;
  shopStatus: StudioShopStatus;
  /** Trading rights, read from the shop row. It only decides which shortcuts are offered; every page and
   *  every mutation checks the gate again on the server, so a read door can never become a trading one. */
  canTrade: boolean;
  children: ReactNode;
}

/**
 * The seller workspace frame: a floating rounded rail inset from the viewport at `lg`, a header row that
 * says which page the seller is in and what stands unread, and below `lg` the shared floating dock painted by
 * the mobile chrome — the same three pieces the completed Delivery Workspace is built from, on the studio's
 * own tokens.
 *
 * The rail is shown at every shop state, including a review the seller is waiting on. A destination that is
 * not open to them yet answers by sending them back to the dashboard, which is the page that explains the
 * gate; hiding the rail instead would leave a seller with no way back to the shop they can already read.
 *
 * The header and the bell read the shop row and the inbox, so both are streamed behind `Suspense` — the page
 * the seller asked for never waits on those queries.
 */
export async function StudioShell({ shop, shopStatus, canTrade, children }: StudioShellProps) {
  const { t } = await getServerI18n();

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <header data-studio-chrome="mobile-header" className="relative z-40 lg:hidden">
        <div className={MOBILE_TOP_INSET}>
          <div
            className={cn(
              MOBILE_PANEL,
              "mx-auto flex min-h-16 w-full max-w-[1180px] flex-nowrap items-center gap-3 px-2 sm:px-4",
              MOBILE_PANEL_DESKTOP_RESET,
            )}
          >
            <Link
              href="/vendor"
              aria-label={t("studio.studioHomeAria")}
              className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent font-display text-[0.8125rem] font-semibold text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
            >
              <span className="truncate">{shop.monogram}</span>
            </Link>
            <div className="min-w-0">
              <p className="truncate text-[0.8125rem] leading-tight font-semibold tracking-[-0.01em]">
                {shop.name}
              </p>
              <p className="truncate text-[0.625rem] leading-tight text-muted-foreground">
                {t("studio.nav.eyebrow")}
              </p>
            </div>
            <div className="ml-auto flex items-center justify-end gap-1.5">
              <Suspense fallback={<StudioNotificationsMenuSkeleton />}>
                <StudioNotificationsMenu previewCount={6} />
              </Suspense>
              <LanguageSwitcher compact />
              <SignOutButton
                label={t("account.signOut")}
                pendingLabel={t("account.signingOut")}
                errorLabel={t("account.signOutFailed")}
                variant="ghost"
                size="sm"
                className="h-11 px-2.5 text-muted-foreground hover:text-foreground lg:h-9 lg:text-foreground"
              />
            </div>
          </div>
        </div>
      </header>

      <div className="lg:flex lg:items-start">
        <StudioWorkspaceSidebar shop={shop} shopStatus={shopStatus} />

        <div className="flex min-w-0 flex-1 flex-col lg:p-3 lg:pl-2">
          <Suspense fallback={<StudioWorkspaceHeaderSkeleton />}>
            <StudioWorkspaceHeader slug={shop.slug} canTrade={canTrade} />
          </Suspense>

          <main id="main" className="studio-bottom-nav-clearance mobile-fields flex-1">
            <div className="studio-rise mx-auto w-full max-w-[1180px] px-4 py-6 sm:px-6 sm:py-8 lg:px-4 lg:pt-1 lg:pb-10">
              {children}
            </div>
          </main>
        </div>
      </div>

      <StudioBottomNav />
    </div>
  );
}
