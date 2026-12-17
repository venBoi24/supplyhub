import { Bell } from "lucide-react";
import Link from "next/link";

import { SignOutButton } from "@/components/auth/sign-out-button";
import {
  MOBILE_PANEL,
  MOBILE_PANEL_DESKTOP_RESET,
  MOBILE_TOP_INSET,
} from "@/components/mobile/mobile-chrome";
import { LanguageSwitcher } from "@/i18n/language-switcher";
import { getServerI18n } from "@/i18n/server";
import { cn } from "@/lib/utils/cn";
import { initialsFor } from "@/lib/utils/initials";

export interface AccountToolbarProfile {
  name: string;
  email: string;
}

/**
 * The account sub-header for phones and tablets, where the desktop rail is gone: the same floating
 * navy glass row the seller studio carries on a phone.
 *
 * It carries the two things the bottom bar cannot: the identity block that the rail shows on desktop,
 * and the buyer's real alerts inbox, which is the seventh destination and so stays here. Deliveries is a
 * bar tab of its own now. Sign out is one tap away here, in the site header's account menu and on the
 * settings page.
 */
export async function AccountToolbar({
  profile,
  unreadCount,
  className,
}: {
  profile: AccountToolbarProfile;
  unreadCount: number;
  className?: string;
}) {
  const { t } = await getServerI18n();

  return (
    <header
      role="region"
      aria-label={t("account.myAccount")}
      data-account-chrome="mobile-header"
      className={cn("relative z-40 lg:hidden", className)}
    >
      <div className={MOBILE_TOP_INSET}>
        <div
          className={cn(
            MOBILE_PANEL,
            "mx-auto flex min-h-16 w-full max-w-[1180px] flex-nowrap items-center gap-3 px-2 sm:px-4",
            MOBILE_PANEL_DESKTOP_RESET,
          )}
        >
          <span
            aria-hidden="true"
            className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent font-display text-[0.8125rem] font-semibold text-accent-foreground"
          >
            <span className="truncate">{initialsFor(profile.name)}</span>
          </span>
          <div className="min-w-0">
            <p className="truncate text-[0.8125rem] leading-tight font-semibold tracking-[-0.01em]">
              {profile.name}
            </p>
            <p className="truncate text-[0.625rem] leading-tight text-muted-foreground">
              {profile.email}
            </p>
          </div>

          <div className="ml-auto flex items-center justify-end gap-1.5">
            <Link
              href="/account/notifications"
              aria-label={
                unreadCount > 0
                  ? t("account.notificationsUnread", { count: unreadCount })
                  : t("account.shell.notifications")
              }
              className="relative grid size-11 place-items-center rounded-xl text-muted-foreground transition-colors hover:bg-surface-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
            >
              <Bell className="size-5" aria-hidden="true" />
              {unreadCount > 0 ? (
                <span
                  aria-hidden="true"
                  className="absolute top-1.5 right-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-accent px-1 font-mono text-[0.5625rem] leading-none text-accent-foreground tabular-nums"
                >
                  {unreadCount > 9 ? "9+" : unreadCount}
                </span>
              ) : null}
            </Link>
            <LanguageSwitcher compact />
            <SignOutButton
              label={t("account.signOut")}
              pendingLabel={t("account.signingOut")}
              errorLabel={t("account.signOutFailed")}
              variant="ghost"
              size="sm"
              className="h-11 px-2.5 text-muted-foreground hover:text-foreground"
            />
          </div>
        </div>
      </div>
    </header>
  );
}
