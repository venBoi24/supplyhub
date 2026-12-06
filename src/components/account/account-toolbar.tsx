import { Bell, Truck } from "lucide-react";
import Link from "next/link";

import { getServerI18n } from "@/i18n/server";
import { cn } from "@/lib/utils/cn";
import { initialsFor } from "@/lib/utils/initials";

export interface AccountToolbarProfile {
  name: string;
  email: string;
}

/**
 * The account sub-header for phones and tablets, where the desktop rail is gone.
 *
 * It carries the two things the bottom bar cannot: the identity block that the rail shows
 * on desktop, and the links that would otherwise be a sixth and seventh bar item — the
 * buyer's real alerts inbox and their deliveries. Sign out stays one tap away in the site
 * header's account menu and on the settings page.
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
    <div
      role="region"
      aria-label={t("account.myAccount")}
      className={cn(
        "flex items-center justify-between gap-3 rounded-xl border border-border bg-surface px-3 py-2 lg:hidden",
        className,
      )}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <span
          aria-hidden="true"
          className="grid size-9 shrink-0 place-items-center rounded-[5px] border border-clay/30 bg-paper font-display text-xs font-semibold text-clay"
        >
          {initialsFor(profile.name)}
        </span>
        <span className="min-w-0">
          <span className="block truncate font-display text-sm leading-tight font-medium tracking-[-0.02em]">
            {profile.name}
          </span>
          <span className="block truncate text-xs leading-tight text-muted-foreground">
            {profile.email}
          </span>
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <Link
          href="/account/deliveries"
          className="inline-flex h-11 items-center gap-1.5 rounded-lg bg-surface-muted px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-border/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none"
        >
          <Truck className="size-4 shrink-0" aria-hidden="true" />
          <span className="hidden min-[380px]:inline">{t("account.shell.deliveries")}</span>
        </Link>

        <Link
          href="/account/notifications"
          aria-label={
            unreadCount > 0
              ? t("account.notificationsUnread", { count: unreadCount })
              : t("account.shell.notifications")
          }
          className="relative grid size-11 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-surface-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none"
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
      </div>
    </div>
  );
}
