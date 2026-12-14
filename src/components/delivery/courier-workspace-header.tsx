import { Bell } from "lucide-react";
import Link from "next/link";

import { CourierBreadcrumb } from "@/components/delivery/courier-breadcrumb";
import { courierHeaderInitials } from "@/components/delivery/courier-ui";
import { LanguageSwitcher } from "@/i18n/language-switcher";
import { getServerI18n } from "@/i18n/server";
import { countUnreadAccountNotifications } from "@/features/account/notifications";
import { getCourierProfileByUser } from "@/server/delivery/queries";
import { cn } from "@/lib/utils/cn";

const GLASS = cn(
  "rounded-[24px] border border-border/70",
  "bg-surface/85 supports-[backdrop-filter]:bg-surface/70 backdrop-blur-xl",
  "shadow-[0_24px_60px_-34px_rgb(2_6_23/0.9),0_2px_10px_-6px_rgb(2_6_23/0.55)]",
);

const STATUS_DOT: Record<string, string> = {
  ONLINE: "bg-success",
  ON_DELIVERY: "bg-warning",
  OFFLINE: "bg-muted-foreground/60",
};

/**
 * The desktop header row: where the courier is, how many alerts stand, and the two account controls the
 * brief allows here. Nothing is decorative — the bell goes to the notification center, the avatar to the
 * profile settings, and the availability chip is read from the stored profile rather than a client guess.
 *
 * It is an async component so the two reads run with the page rather than before it; the shell wraps it in
 * `Suspense`, so a slow database never holds back the content the courier came to see.
 */
export async function CourierWorkspaceHeader({
  actor,
}: {
  actor: { id: string; name: string; email: string };
}) {
  const [{ t }, profile, unread] = await Promise.all([
    getServerI18n(),
    getCourierProfileByUser(actor.id),
    countUnreadAccountNotifications(actor.id),
  ]);
  const availability = profile?.availability ?? "OFFLINE";
  const dot = STATUS_DOT[availability] ?? STATUS_DOT.OFFLINE;

  return (
    <header className="sticky top-3 z-30 mb-5 hidden lg:block">
      <div className={cn(GLASS, "relative flex min-h-16 flex-wrap items-center gap-3 px-5 py-3")}>
        <CourierBreadcrumb />

        <div className="ml-auto flex items-center gap-2">
          <Link
            href="/courier"
            className="inline-flex min-h-9 items-center gap-2 rounded-md border border-border/70 bg-surface px-3 text-xs font-medium transition-colors hover:border-border-strong focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            title={t("delivery.courierApp.home.availability")}
          >
            <span aria-hidden="true" className={cn("size-2 rounded-full", dot)} />
            {t(`delivery.statuses.availability.${availability}`)}
          </Link>

          <Link
            href="/courier/notifications"
            aria-label={
              unread > 0
                ? t("delivery.nav.notificationsUnread", { count: unread })
                : t("delivery.nav.notifications")
            }
            className="relative inline-flex size-9 items-center justify-center rounded-md border border-border/70 bg-surface transition-colors hover:border-border-strong focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <Bell className="size-4" aria-hidden="true" />
            {unread > 0 ? (
              <span
                aria-hidden="true"
                className="absolute -top-1 -right-1 grid min-w-[1.125rem] place-items-center rounded-full bg-accent px-1 py-0.5 text-[0.625rem] leading-none font-semibold text-accent-foreground tabular-nums"
              >
                {unread > 99 ? "99+" : unread}
              </span>
            ) : null}
          </Link>

          <LanguageSwitcher compact />

          <Link
            href="/courier/settings/account"
            className="inline-flex min-h-9 items-center gap-2 rounded-md border border-border/70 bg-surface px-2 pr-3 transition-colors hover:border-border-strong focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <span
              aria-hidden="true"
              className="grid size-7 shrink-0 place-items-center rounded-full bg-accent text-[0.6875rem] font-bold text-accent-foreground"
            >
              {courierHeaderInitials(actor.name)}
            </span>
            <span className="hidden max-w-[9rem] truncate text-xs font-medium xl:inline">
              {actor.name}
            </span>
          </Link>
        </div>
      </div>
    </header>
  );
}

export function CourierWorkspaceHeaderSkeleton() {
  return <div aria-hidden="true" className="hidden h-16 min-h-16 rounded-[24px] lg:block" />;
}
