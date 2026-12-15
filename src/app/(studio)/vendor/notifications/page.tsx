import type { Metadata } from "next";
import { Bell, CircleDot, ShieldCheck, ShoppingCart, Truck, Users } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { StudioPageHead } from "@/components/vendor/studio-page-head";
import { StudioPanel } from "@/components/vendor/studio-panel";
import {
  countUnreadAccountNotifications,
  listAccountNotifications,
  readNotificationLinks,
} from "@/features/account/notifications";
import {
  STUDIO_NOTIFICATION_GROUPS,
  groupStudioNotifications,
  normalizeStudioInboxFilter,
  studioNotificationGroup,
  studioNotificationMessage,
  type StudioNotificationGroup,
} from "@/features/vendors/studio-notifications";
import { getServerI18n } from "@/i18n/server";
import type { Translator } from "@/i18n/dictionary";

type I18nFormatter = (
  value: Date | number | string,
  options?: Intl.DateTimeFormatOptions,
) => string;
import { requireActor } from "@/server/auth/guards";
import { cn } from "@/lib/utils/cn";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("studio.notifications.title"),
    description: t("studio.notifications.intro"),
    robots: { index: false, follow: false },
  };
}

export const instant = false;

const GROUP_ICON: Record<StudioNotificationGroup, LucideIcon> = {
  deliveries: Truck,
  shop: ShieldCheck,
  drivers: Users,
  account: ShoppingCart,
  other: CircleDot,
};

const FILTERS = ["all", ...STUDIO_NOTIFICATION_GROUPS.filter((g) => g !== "other")] as const;

function searchParamValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default function StudioNotificationsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense fallback={<InboxSkeleton />}>
      <InboxContent searchParams={searchParams} />
    </Suspense>
  );
}

/**
 * The seller's whole inbox. The bell shows what is newest; this shows everything, grouped by the workflow
 * that wrote it — deliveries, the shop's own review, the drivers the seller added — so a seller looking for
 * one decision reads a short list per subject instead of one long one.
 *
 * Filtering is a URL parameter rather than client state, so a shared link, a refresh and the back button all
 * land on the same view, and a phone that never hydrated still filters.
 */
async function InboxContent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ t, formatDate, formatTime }, actor, params] = await Promise.all([
    getServerI18n(),
    requireActor("/vendor/notifications"),
    searchParams,
  ]);
  const [rows, unread] = await Promise.all([
    listAccountNotifications(actor.id, 50),
    countUnreadAccountNotifications(actor.id),
  ]);

  const active = normalizeStudioInboxFilter(searchParamValue(params.group));
  const justRead = searchParamValue(params.read) === "1";
  const { sections } = groupStudioNotifications(rows);
  const shown = active === "all" ? sections : sections.filter((s) => s.group === active);
  const visible = shown.reduce((total, section) => total + section.items.length, 0);

  return (
    <>
      <StudioPageHead
        title={t("studio.notifications.title")}
        description={t("studio.notifications.intro")}
        note={
          unread > 0
            ? t("studio.notifications.unreadCount", { count: unread })
            : t("studio.notifications.allRead")
        }
        action={
          unread > 0 ? (
            <form method="post" action="/api/vendor/notifications/read">
              <input type="hidden" name="all" value="1" />
              <button
                type="submit"
                className="inline-flex min-h-9 items-center rounded-md border border-border bg-surface px-3 text-xs font-medium transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                {t("studio.notifications.markAll")}
              </button>
            </form>
          ) : null
        }
      />

      {justRead ? (
        <p
          role="status"
          className="mb-4 rounded-lg border border-success/40 bg-success/10 px-3.5 py-2.5 text-xs text-foreground"
        >
          {t("account.notifications.markedNotice")}
        </p>
      ) : null}

      <div
        className="mb-5 flex flex-wrap gap-1.5"
        role="group"
        aria-label={t("studio.notifications.filtersAria")}
      >
        {FILTERS.map((filter) => {
          const selected = filter === active;
          return (
            <Link
              key={filter}
              href={
                filter === "all" ? "/vendor/notifications" : `/vendor/notifications?group=${filter}`
              }
              aria-current={selected ? "page" : undefined}
              className={cn(
                "inline-flex min-h-9 items-center rounded-full border px-3 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                selected
                  ? "border-accent/40 bg-accent-soft text-foreground"
                  : "border-border bg-surface text-muted-foreground hover:border-border-strong hover:text-foreground",
              )}
            >
              {filter === "all"
                ? t("studio.notifications.filterAll")
                : t(`studio.notifications.groups.${filter}`)}
            </Link>
          );
        })}
      </div>

      {visible === 0 ? (
        <EmptyState
          icon={<Bell className="size-5" aria-hidden="true" />}
          title={
            active === "all"
              ? t("studio.notifications.emptyTitle")
              : t("studio.notifications.filterEmptyTitle")
          }
          description={
            active === "all"
              ? t("studio.notifications.emptyBody")
              : t("studio.notifications.filterEmptyBody")
          }
        />
      ) : (
        <div className="space-y-5">
          {shown.map((section) => {
            return (
              <StudioPanel
                key={section.group}
                id={`studio-inbox-${section.group}`}
                eyebrow={
                  section.unread > 0
                    ? t("studio.notifications.groupUnread", { count: section.unread })
                    : undefined
                }
                title={t(`studio.notifications.groups.${section.group}`)}
                bodyClassName="p-0"
              >
                <ul>
                  {section.items.map((row) => (
                    <NotificationRow
                      key={row.id}
                      row={row}
                      t={t}
                      formatDate={formatDate}
                      formatTime={formatTime}
                    />
                  ))}
                </ul>
              </StudioPanel>
            );
          })}
        </div>
      )}
    </>
  );
}

/**
 * One row. The row itself is the link: it goes to the notification's own page, where the full message is
 * settled as read and its order or shipment reference is checked against this shop before it becomes a jump.
 * A reference is printed as text whenever it exists; it only becomes a link on the detail page, where it
 * has been proved to belong to this seller.
 */
function NotificationRow({
  row,
  t,
  formatDate,
  formatTime,
}: {
  row: Awaited<ReturnType<typeof listAccountNotifications>>[number];
  t: Translator;
  formatDate: I18nFormatter;
  formatTime: I18nFormatter;
}) {
  const group = studioNotificationGroup(row.type);
  const Icon = GROUP_ICON[group];
  const { title, body } = studioNotificationMessage(
    t,
    row,
    t(`studio.notifications.groups.${group}`),
  );
  const links = readNotificationLinks(row.data);
  const reference = links.shipmentNumber ?? links.orderNumber;

  return (
    <li className="border-b border-border last:border-b-0">
      <Link
        href={`/vendor/notifications/${row.id}`}
        className="flex items-start gap-3 px-4 py-3.5 transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset sm:px-5"
      >
        <span
          aria-hidden="true"
          className={cn(
            "mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg",
            row.readAt ? "bg-surface-muted text-muted-foreground" : "bg-accent-soft text-accent",
          )}
        >
          <Icon className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span
              className={cn(
                "min-w-0 text-sm",
                row.readAt ? "font-medium text-muted-foreground" : "font-semibold",
              )}
            >
              {title}
            </span>
            {!row.readAt ? (
              <span className="rounded-full bg-accent/12 px-1.5 py-0.5 text-[0.5625rem] font-semibold tracking-wide text-accent uppercase">
                {t("studio.notifications.newBadge")}
              </span>
            ) : null}
          </span>
          {body ? (
            <span className="mt-1 block text-[0.8125rem] leading-5 text-muted-foreground">
              {body}
            </span>
          ) : null}
          <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.6875rem] text-muted-foreground">
            <span className="font-mono tabular-nums">
              {formatDate(row.createdAt)} · {formatTime(row.createdAt)}
            </span>
            {reference ? <span className="font-mono tracking-tight">{reference}</span> : null}
          </span>
        </span>
        {!row.readAt ? (
          <span aria-hidden="true" className="mt-1.5 size-1.5 shrink-0 rounded-full bg-accent" />
        ) : null}
      </Link>
    </li>
  );
}

function InboxSkeleton() {
  return (
    <div role="status" aria-label="Loading">
      <Skeleton className="h-7 w-40" />
      <div className="mt-5 flex gap-1.5">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-9 w-24 rounded-full" />
        ))}
      </div>
      <Skeleton className="mt-5 h-64 w-full rounded-xl" />
      <span className="sr-only">Loading</span>
    </div>
  );
}
