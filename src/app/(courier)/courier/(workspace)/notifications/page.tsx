import type { Metadata } from "next";
import { Bell, Inbox, LifeBuoy, ShieldCheck, Truck, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import {
  CourierEmptyState,
  CourierPageHeader,
  CourierPanel,
  CourierPanelHeading,
  CourierTabStrip,
} from "@/components/delivery/courier-ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import {
  countUnreadAccountNotifications,
  listAccountNotifications,
  readNotificationLinks,
} from "@/features/account/notifications";
import {
  groupCourierNotifications,
  normalizeCourierInboxFilter,
  type CourierNotificationGroup,
} from "@/features/delivery/courier-notifications";
import { getServerI18n, type ServerI18n } from "@/i18n/server";
import { requireApprovedCourier } from "@/server/auth/guards";
import { cn } from "@/lib/utils/cn";

type NotificationRow = Awaited<ReturnType<typeof listAccountNotifications>>[number];

const GROUP_PRESENTATION: Record<CourierNotificationGroup, { icon: LucideIcon; href: string }> = {
  offers: { icon: Inbox, href: "/courier/offers" },
  deliveries: { icon: Truck, href: "/courier/deliveries" },
  account: { icon: ShieldCheck, href: "/courier/settings/verification" },
  support: { icon: LifeBuoy, href: "/courier/settings/issues" },
  other: { icon: Bell, href: "/courier/support" },
};

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.courierApp.notifications.title"),
    description: t("delivery.courierApp.notifications.description"),
    robots: { index: false, follow: false },
  };
}

export default function CourierNotificationsPage({
  searchParams,
}: PageProps<"/courier/notifications">) {
  return (
    <Suspense fallback={<NotificationsSkeleton />}>
      <NotificationsContent searchParams={searchParams} />
    </Suspense>
  );
}

async function NotificationsContent({
  searchParams,
}: {
  searchParams: PageProps<"/courier/notifications">["searchParams"];
}) {
  const [i18n, { actor }, params] = await Promise.all([
    getServerI18n(),
    requireApprovedCourier("/courier/notifications"),
    searchParams,
  ]);
  const { t, formatDate, formatTime } = i18n;
  const filter = normalizeCourierInboxFilter(params.group);

  const [notifications, unreadCount] = await Promise.all([
    listAccountNotifications(actor.id, 50),
    countUnreadAccountNotifications(actor.id),
  ]);
  const { sections } = groupCourierNotifications(notifications);
  const visible = filter === "all" ? sections : sections.filter((s) => s.group === filter);
  const ns = "delivery.courierApp.notifications";

  return (
    <>
      <CourierPageHeader
        eyebrow={t(`${ns}.eyebrow`)}
        title={t(`${ns}.title`)}
        description={t(`${ns}.description`)}
        action={
          unreadCount > 0 ? (
            <Badge tone="accent">
              {t("delivery.courier.notificationsUnread", { count: unreadCount })}
            </Badge>
          ) : null
        }
      />

      <CourierTabStrip
        label={t(`${ns}.tabsAria`)}
        active={filter}
        tabs={[
          {
            key: "all",
            href: "/courier/notifications",
            label: t(`${ns}.filterAll`),
            count: notifications.length,
            icon: Bell,
          },
          ...sections.map((section) => ({
            key: section.group,
            href: `/courier/notifications?group=${section.group}`,
            label: t(`${ns}.group${cap(section.group)}`),
            count: section.items.length,
            icon: GROUP_PRESENTATION[section.group].icon,
          })),
        ]}
      />

      {notifications.length === 0 ? (
        <CourierPanel className="overflow-hidden">
          <CourierEmptyState
            icon={Bell}
            title={t(`${ns}.emptyTitle`)}
            body={t(`${ns}.emptyBody`)}
            action={
              <Button asChild variant="secondary" size="md">
                <Link href="/courier/offers">{t("delivery.nav.offers")}</Link>
              </Button>
            }
          />
        </CourierPanel>
      ) : visible.length === 0 ? (
        <CourierPanel className="overflow-hidden">
          <CourierEmptyState
            icon={Bell}
            title={t(`${ns}.filterEmptyTitle`)}
            body={t(`${ns}.filterEmptyBody`)}
            action={
              <Button asChild variant="secondary" size="md">
                <Link href="/courier/notifications">{t(`${ns}.filterAll`)}</Link>
              </Button>
            }
          />
        </CourierPanel>
      ) : (
        <div className="space-y-4">
          {visible.map((section) => {
            const Icon = GROUP_PRESENTATION[section.group].icon;
            return (
              <CourierPanel key={section.group} className="overflow-hidden">
                <CourierPanelHeading
                  icon={Icon}
                  title={t(`${ns}.group${cap(section.group)}`)}
                  meta={
                    section.unread > 0 ? (
                      <Badge tone="accent">
                        {t(`${ns}.groupUnread`, { count: section.unread })}
                      </Badge>
                    ) : (
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {section.items.length}
                      </span>
                    )
                  }
                />
                <ul className="divide-y divide-border/60">
                  {section.items.map((notification) => (
                    <NotificationRow
                      key={notification.id}
                      notification={notification}
                      href={GROUP_PRESENTATION[section.group].href}
                      i18n={{ t, formatDate, formatTime }}
                    />
                  ))}
                </ul>
              </CourierPanel>
            );
          })}

          <Notice tone="info">{t(`${ns}.readOnlyNote`)}</Notice>
        </div>
      )}
    </>
  );
}

/**
 * Titles and bodies are dictionary keys written by the workflow that created the row, with the shipment or
 * order reference in `data`. Both are treated as untrusted: a key no locale defines falls back to plain
 * copy, and only the two validated references become text.
 */
function NotificationRow({
  notification,
  href,
  i18n,
}: {
  notification: NotificationRow;
  href: string;
  i18n: Pick<ServerI18n, "t" | "formatDate" | "formatTime">;
}) {
  const { t, formatDate, formatTime } = i18n;
  const unread = notification.readAt === null;
  const links = readNotificationLinks(notification.data);
  const vars = {
    shipmentNumber: links.shipmentNumber ?? "",
    orderNumber: links.orderNumber ?? "",
  };
  const title = resolveMessage(
    t,
    notification.titleKey,
    t("account.notifications.genericTitle"),
    vars,
  );
  const body = resolveMessage(
    t,
    notification.bodyKey,
    t("account.notifications.genericBody"),
    vars,
  );

  return (
    <li>
      <article className={cn("flex gap-3 px-4 py-3.5 sm:px-5", unread && "bg-accent-soft/30")}>
        <span
          aria-hidden="true"
          className={cn(
            "mt-1.5 size-2 shrink-0 rounded-full",
            unread ? "bg-accent" : "bg-border-strong/70",
          )}
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className={cn("min-w-0 text-sm", unread ? "font-semibold" : "font-medium")}>
              {title}
            </p>
            {unread ? <Badge tone="accent">{t("account.notifications.unreadBadge")}</Badge> : null}
          </div>
          {body.includes("{") ? null : (
            <p className="mt-1 text-xs leading-5 text-muted-foreground">{body}</p>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <p className="font-mono tabular-nums">
              {formatDate(notification.createdAt)} · {formatTime(notification.createdAt)}
            </p>
            <Link
              href={href}
              className="font-medium text-accent underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {t("delivery.courierApp.notifications.open")}
            </Link>
          </div>
        </div>
      </article>
    </li>
  );
}

function resolveMessage(
  t: ServerI18n["t"],
  key: string,
  fallback: string,
  vars: Record<string, string>,
): string {
  const value = t(key, vars);
  return value === key ? fallback : value;
}

function cap(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

async function NotificationsSkeleton() {
  const { t } = await getServerI18n();

  return (
    <div role="status" aria-label={t("common.loading")}>
      <Skeleton className="h-8 w-56" />
      <Skeleton className="mt-2 h-4 w-72 max-w-full" />
      <Skeleton className="mt-6 h-14 w-full rounded-2xl" />
      <Skeleton className="mt-4 h-64 w-full rounded-2xl" />
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
