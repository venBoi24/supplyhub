import { cache } from "react";
import { Bell } from "lucide-react";
import Link from "next/link";

import { countUnreadAccountNotifications } from "@/features/account/notifications";
import { getServerI18n } from "@/i18n/server";
import { cn } from "@/lib/utils/cn";

/**
 * The courier's way into their inbox, with the unread count on it.
 *
 * The frame is drawn twice — the phone header above `lg` and the desktop rail below it are different boxes
 * — but the count belongs to the account, not to either box. `courierUnreadCount` is request-scoped, so the
 * two copies of the bell settle on one read rather than two.
 *
 * A number this component cannot verify is a number it does not print: the badge appears only when
 * something stands unread, and the accessible name says that count out loud, which the visual dot cannot.
 */
export const courierUnreadCount = cache(countUnreadAccountNotifications);

/** A backlog this wide is reported as a cap, so neither frame has to grow for it. */
function badgeText(unread: number): string {
  return unread > 99 ? "99+" : String(unread);
}

export async function CourierNotificationBell({
  userId,
  unread,
  className,
}: {
  userId: string;
  /** A count the caller has already taken. Left out, the bell reads it under the caller's own boundary. */
  unread?: number;
  className?: string;
}) {
  const count = unread === undefined ? await courierUnreadCount(userId) : unread;
  const { t } = await getServerI18n();

  return (
    <Link
      href="/courier/notifications"
      aria-label={
        count > 0
          ? t("delivery.nav.notificationsUnread", { count })
          : t("delivery.nav.notifications")
      }
      className={cn(
        "relative inline-flex size-9 items-center justify-center rounded-md border border-border/70 transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        className,
      )}
    >
      <Bell className="size-4" aria-hidden="true" />
      {count > 0 ? (
        <span
          aria-hidden="true"
          className="absolute -top-1 -right-1 grid min-w-[1.125rem] place-items-center rounded-full bg-accent px-1 py-0.5 text-[0.625rem] leading-none font-semibold text-accent-foreground tabular-nums"
        >
          {badgeText(count)}
        </span>
      ) : null}
    </Link>
  );
}

/** The same box with nothing in the corner, so a header never jumps when the count lands. */
export function CourierNotificationBellSkeleton() {
  return (
    <span
      aria-hidden="true"
      className="inline-flex size-9 items-center justify-center rounded-md border border-border/70 bg-surface-muted/60"
    >
      <Bell className="size-4 text-muted-foreground" />
    </span>
  );
}
