import { Bell } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { countUnreadAccountNotifications } from "@/features/account/notifications";
import { getServerI18n } from "@/i18n/server";
import { getSessionActor } from "@/server/auth/session";

const BADGE_CAP = 9;

export async function NotificationsBellContent() {
  const [{ t }, actor] = await Promise.all([getServerI18n(), getSessionActor()]);
  if (!actor) return null;
  const unread = await countUnreadAccountNotifications(actor.id);

  return (
    <Link
      href="/account/notifications"
      data-notifications-bell
      aria-label={
        unread > 0
          ? t("account.notificationsUnread", { count: unread })
          : t("account.shell.notifications")
      }
      className="relative grid size-11 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-surface-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
    >
      <Bell className="size-5" aria-hidden="true" />
      {unread > 0 ? (
        <span
          aria-hidden="true"
          className="absolute top-1.5 right-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-accent px-1 font-mono text-[0.5625rem] leading-none text-accent-foreground"
        >
          {unread > BADGE_CAP ? `${BADGE_CAP}+` : unread}
        </span>
      ) : null}
    </Link>
  );
}

/**
 * Streams the signed-in buyer's real unread inbox count, the same query the account shell
 * uses. A visitor without a session has no inbox to preview, so the bell is absent rather
 * than a link that only bounces them to sign-in.
 */
export function NotificationsBell() {
  return (
    <Suspense
      fallback={
        <span
          aria-hidden="true"
          className="block size-11 animate-pulse rounded-md bg-surface-muted"
        />
      }
    >
      <NotificationsBellContent />
    </Suspense>
  );
}
