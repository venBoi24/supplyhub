import type { Metadata } from "next";
import { Bell, CircleDot, Package, Store, Truck, Users, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import {
  countUnreadAccountNotifications,
  listAccountNotifications,
  readNotificationLinks,
  type AccountNotificationRow,
} from "@/features/account/notifications";
import {
  ADMIN_INBOX_FILTERS,
  adminNotificationGroup,
  groupAdminNotifications,
  normalizeAdminInboxFilter,
  type AdminNotificationGroup,
} from "@/features/admin/notifications";
import { paginationHref, searchParamValue } from "@/features/admin/filters";
import { studioNotificationMessage } from "@/features/vendors/studio-notifications";
import { getServerI18n, type ServerI18n } from "@/i18n/server";
import { requireAdmin } from "@/server/auth/guards";
import { cn } from "@/lib/utils/cn";

import { Empty, FilterTabs, Section } from "../delivery/_ui/panels";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("admin.notifications.title"),
    description: t("admin.notifications.intro"),
    robots: { index: false, follow: false },
  };
}

export const instant = false;

const GROUP_ICON: Record<AdminNotificationGroup, LucideIcon> = {
  deliveries: Truck,
  sellers: Store,
  drivers: Users,
  catalog: Package,
  other: CircleDot,
};

export default function AdminNotificationsPage(props: PageProps<"/admin/notifications">) {
  return (
    <Suspense fallback={<InboxSkeleton />}>
      <InboxContent searchParams={props.searchParams} />
    </Suspense>
  );
}

/**
 * The administrator's whole inbox: everything the header bell previews, grouped by the workflow that
 * wrote it. Grouping, the unread count and the message rules are the same ones the bell uses, so a row
 * never reads differently in one place than the other.
 *
 * Filtering is a URL parameter rather than client state, so a refresh, a shared link and the back
 * button all land on the same view — and a phone that never hydrates still filters.
 */
async function InboxContent({
  searchParams,
}: {
  searchParams: PageProps<"/admin/notifications">["searchParams"];
}) {
  const [{ t, formatDate, formatTime }, actor] = await Promise.all([
    getServerI18n(),
    requireAdmin(),
  ]);
  // The administrator's own inbox, addressed by the session id. `requireAdmin()` above is what
  // authorises the read; the row set is still filtered to this account like every other inbox.
  const [rows, unread] = await Promise.all([
    listAccountNotifications(actor.id, 50),
    countUnreadAccountNotifications(actor.id),
  ]);
  const params = await searchParams;
  const active = normalizeAdminInboxFilter(searchParamValue(params.group));
  const { sections } = groupAdminNotifications(rows);
  const shown = active === "all" ? sections : sections.filter((s) => s.group === active);
  const visible = shown.reduce((total, section) => total + section.items.length, 0);

  return (
    <div className="px-4 py-6 sm:px-6 lg:px-8">
      <div className="min-w-0">
        <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] sm:text-[1.75rem]">
          {t("admin.notifications.title")}
        </h1>
        <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground sm:text-[0.8125rem]">
          {t("admin.notifications.intro")}
        </p>
        <p
          className={cn(
            "mt-2 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[0.6875rem] font-medium",
            unread > 0
              ? "border-accent/40 bg-accent-soft text-foreground"
              : "border-border bg-surface text-muted-foreground",
          )}
        >
          {unread > 0
            ? t("admin.notifications.unreadCount", { count: unread })
            : t("admin.notifications.allRead")}
        </p>
      </div>

      <div className="mt-4">
        <FilterTabs
          label={t("admin.notifications.filtersAria")}
          links={ADMIN_INBOX_FILTERS.map((filter) => ({
            href: paginationHref(
              "/admin/notifications",
              { group: filter === "all" ? undefined : filter },
              1,
            ),
            label:
              filter === "all"
                ? t("admin.notifications.filterAll")
                : t(`admin.notifications.groups.${filter}`),
            active: filter === active,
          }))}
        />
      </div>

      <div className="mt-3 space-y-3">
        {visible === 0 ? (
          <Section
            icon={Bell}
            title={
              active === "all"
                ? t("admin.notifications.heading")
                : t("admin.notifications.filterEmptyTitle")
            }
          >
            <Empty
              label={
                active === "all"
                  ? t("admin.notifications.emptyBody")
                  : t("admin.notifications.filterEmptyBody")
              }
            />
          </Section>
        ) : (
          shown.map((section) => {
            const Icon = GROUP_ICON[section.group];
            return (
              <Section
                key={section.group}
                icon={Icon}
                title={t(`admin.notifications.groups.${section.group}`)}
                action={
                  section.unread > 0 ? (
                    <span className="shrink-0 text-[0.6875rem] font-medium text-accent">
                      {t("admin.notifications.groupUnread", { count: section.unread })}
                    </span>
                  ) : null
                }
              >
                <ul className="divide-y divide-border">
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
              </Section>
            );
          })
        )}
      </div>
    </div>
  );
}

/**
 * One row. The row is the link to the notice's own page, which is where it is settled as read and where
 * a reference is checked before it becomes a jump. Here the reference is only ever printed as text, so a
 * payload that names a shipment nobody created still cannot steer an administrator's click.
 */
function NotificationRow({
  row,
  t,
  formatDate,
  formatTime,
}: {
  row: AccountNotificationRow;
  t: ServerI18n["t"];
  formatDate: ServerI18n["formatDate"];
  formatTime: ServerI18n["formatTime"];
}) {
  const group = adminNotificationGroup(row.type);
  const Icon = GROUP_ICON[group];
  const { title, body } = studioNotificationMessage(
    t,
    row,
    t(`admin.notifications.groups.${group}`),
  );
  const links = readNotificationLinks(row.data);
  const reference = links.shipmentNumber ?? links.orderNumber;

  return (
    <li>
      <Link
        href={`/admin/notifications/${row.id}`}
        className="flex items-start gap-3 px-4 py-3.5 transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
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
                {t("admin.notifications.newBadge")}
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

async function InboxSkeleton() {
  const { t } = await getServerI18n();

  return (
    <div role="status" aria-label={t("common.loading")} className="px-4 py-6 sm:px-6 lg:px-8">
      <Skeleton className="h-7 w-52" />
      <Skeleton className="mt-2 h-3.5 w-80 max-w-full" />
      <Skeleton className="mt-4 h-9 w-full max-w-lg" />
      <Skeleton className="mt-3 h-72 w-full rounded-xl" />
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}
