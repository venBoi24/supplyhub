import type { Metadata } from "next";
import { ArrowRight, Bell, FileCheck2, Truck } from "lucide-react";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";

import { AccountPageHead } from "@/components/account/account-page-head";
import { SubmitButton } from "@/components/forms/submit-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import { markAccountNotificationsReadAction } from "@/features/account/actions";
import {
  countUnreadAccountNotifications,
  listAccountNotifications,
  readNotificationLinks,
} from "@/features/account/notifications";
import { studioNotificationMessage } from "@/features/vendors/studio-notifications";
import { getServerI18n, type ServerI18n } from "@/i18n/server";
import { requireActor } from "@/server/auth/guards";
import { cn } from "@/lib/utils/cn";

type AccountNotificationRow = Awaited<ReturnType<typeof listAccountNotifications>>[number];

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("account.notifications.metaTitle"),
    description: t("account.notifications.metaDescription"),
    robots: { index: false, follow: false },
  };
}

export default function AccountNotificationsPage({
  searchParams,
}: PageProps<"/account/notifications">) {
  return (
    <Suspense fallback={<NotificationsSkeleton />}>
      <NotificationsContent searchParams={searchParams} />
    </Suspense>
  );
}

function searchParamValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

async function NotificationsContent({
  searchParams,
}: {
  searchParams: PageProps<"/account/notifications">["searchParams"];
}) {
  const [{ t, formatDate, formatTime }, actor] = await Promise.all([
    getServerI18n(),
    requireActor("/account/notifications"),
  ]);
  const params = await searchParams;
  const [notifications, unreadCount] = await Promise.all([
    listAccountNotifications(actor.id),
    countUnreadAccountNotifications(actor.id),
  ]);
  const justRead = searchParamValue(params.read) === "1";

  return (
    <div>
      <AccountPageHead
        title={t("account.notifications.title")}
        description={
          unreadCount > 0
            ? t("account.notifications.unreadCount", { count: unreadCount })
            : t("account.notifications.intro")
        }
        action={
          unreadCount > 0 ? (
            <form action={markAccountNotificationsReadAction}>
              <SubmitButton
                pendingLabel={t("account.notifications.markingRead")}
                variant="secondary"
                size="sm"
              >
                {t("account.notifications.markAllRead")}
              </SubmitButton>
            </form>
          ) : null
        }
      />

      {justRead ? (
        <Notice tone="success" className="mb-4">
          {t("account.notifications.markedNotice")}
        </Notice>
      ) : null}

      <div>
        {notifications.length === 0 ? (
          <EmptyState
            icon={<Bell className="size-5" aria-hidden="true" />}
            title={t("account.notifications.emptyTitle")}
            description={t("account.notifications.emptyBody")}
          >
            <Button asChild>
              <Link href="/products">{t("common.browseCatalog")}</Link>
            </Button>
            <Button asChild variant="secondary">
              <Link href="/account/orders">{t("account.myOrders")}</Link>
            </Button>
          </EmptyState>
        ) : (
          <ul className="space-y-3">
            {notifications.map((notification) => (
              <li key={notification.id}>
                <NotificationRow notification={notification} i18n={{ t, formatDate, formatTime }} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function notificationIcon(type: string): ReactNode {
  const className = "size-4 shrink-0 text-muted-foreground";

  if (type.startsWith("shipment")) {
    return <Truck className={className} aria-hidden="true" />;
  }

  if (type.startsWith("courier")) {
    return <FileCheck2 className={className} aria-hidden="true" />;
  }

  return <Bell className={className} aria-hidden="true" />;
}

function NotificationRow({
  notification,
  i18n,
}: {
  notification: AccountNotificationRow;
  i18n: Pick<ServerI18n, "t" | "formatDate" | "formatTime">;
}) {
  const { t, formatDate, formatTime } = i18n;
  const unread = notification.readAt === null;
  const links = readNotificationLinks(notification.data);
  // Titles and bodies are dictionary keys written by the workflow that created the row, and the
  // templates name the references they need. `studioNotificationMessage` is the reader every other
  // inbox already uses: it fills those references from the row's own payload, and a body still holding
  // a brace after that is dropped rather than read out with the placeholder on screen.
  const message = studioNotificationMessage(
    t,
    notification,
    t("account.notifications.genericTitle"),
  );
  const body = message.body ?? t("account.notifications.genericBody");

  return (
    <article
      className={cn(
        "rounded-xl border border-border bg-surface p-4 sm:p-5",
        unread ? "border-accent/30 bg-accent-soft/30" : "bg-surface",
      )}
    >
      <div className="flex gap-3">
        <span
          aria-hidden="true"
          className={cn(
            "mt-2 size-2 shrink-0 rounded-full",
            unread ? "bg-accent" : "bg-border-strong/70",
          )}
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {notificationIcon(notification.type)}
            <Link
              href={`/account/notifications/${notification.id}`}
              className={cn(
                "min-w-0 rounded-sm text-sm underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                unread ? "font-semibold" : "font-medium",
              )}
            >
              {message.title}
            </Link>
            {unread ? <Badge tone="accent">{t("account.notifications.unreadBadge")}</Badge> : null}
          </div>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">{body}</p>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <p className="tabular-nums">
              {formatDate(notification.createdAt)} · {formatTime(notification.createdAt)}
            </p>
            {links.orderNumber ? (
              <Link
                href={`/orders/${links.orderNumber}`}
                className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
              >
                {t("account.notifications.viewOrder")}
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            ) : null}
            {links.shipmentNumber ? (
              <Link
                href="/account/deliveries"
                className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
              >
                {t("account.notifications.viewDelivery", {
                  number: links.shipmentNumber,
                })}
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            ) : null}
          </div>
        </div>
      </div>
    </article>
  );
}

async function NotificationsSkeleton() {
  const { t } = await getServerI18n();

  return (
    <div role="status" aria-label={t("common.loading")}>
      <div className="mb-5">
        <Skeleton className="h-7 w-40" />
        <Skeleton className="mt-2 h-3.5 w-80 max-w-full" />
      </div>
      <div className="space-y-3">
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-24 w-full rounded-xl" />
      </div>
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
