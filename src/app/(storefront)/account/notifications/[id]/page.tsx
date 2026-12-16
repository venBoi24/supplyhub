import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Bell } from "lucide-react";
import { z } from "zod";

import {
  getAccountNotification,
  markAccountNotificationRead,
  readNotificationLinks,
} from "@/features/account/notifications";
import { studioNotificationMessage } from "@/features/vendors/studio-notifications";
import { getServerI18n } from "@/i18n/server";
import { requireActor } from "@/server/auth/guards";

export const instant = false;

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("account.notifications.detailTitle"),
    robots: { index: false, follow: false },
  };
}

/** A path segment is untrusted input: anything that is not a notification id is simply not there. */
const paramsSchema = z.object({ id: z.string().uuid() });

/**
 * One notice on its own page, which is what turns a buyer's unread row into a read one. The row is fetched
 * by the pair that authorises it — session id and notification id — so a link to someone else's notice
 * reads as missing and writes nothing.
 *
 * The references the inbox already offers stay here: an order number goes to that order, a shipment number
 * to the deliveries screen. Both come from `readNotificationLinks`, so nothing unvalidated becomes a link.
 */
export default async function AccountNotificationDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const parsed = paramsSchema.safeParse(await params);
  if (!parsed.success) {
    notFound();
  }

  const [{ t, formatDate, formatTime }, actor] = await Promise.all([
    getServerI18n(),
    requireActor("/account/notifications"),
  ]);

  const row = await getAccountNotification(actor.id, parsed.data.id);
  if (!row) {
    notFound();
  }

  // Opening the notice is the read, and only an unread row is touched, so a reload writes nothing.
  if (!row.readAt) {
    await markAccountNotificationRead(actor.id, row.id);
  }

  const message = studioNotificationMessage(t, row, t("account.notifications.genericTitle"));
  const links = readNotificationLinks(row.data);

  return (
    <div>
      <Link
        href="/account/notifications"
        className="inline-flex min-h-9 items-center gap-1.5 rounded-md text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <ArrowLeft className="size-3.5" aria-hidden="true" />
        {t("account.notifications.back")}
      </Link>

      <header className="mt-4 border-b border-border pb-6">
        <p className="eyebrow text-muted-foreground">{t("account.notifications.eyebrow")}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span
            aria-hidden="true"
            className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent"
          >
            <Bell className="size-4" />
          </span>
          <h1 className="min-w-0 font-display text-2xl leading-none font-medium tracking-[-0.04em] sm:text-3xl">
            {message.title}
          </h1>
        </div>
        <p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground">
          {message.body ?? t("account.notifications.genericBody")}
        </p>
        <p className="mt-3 text-xs text-muted-foreground tabular-nums">
          {t("account.notifications.receivedAt", {
            date: formatDate(row.createdAt),
            time: formatTime(row.createdAt),
          })}
        </p>
      </header>

      {links.orderNumber || links.shipmentNumber ? (
        <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2">
          {links.orderNumber ? (
            <Link
              href={`/orders/${links.orderNumber}`}
              className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {t("account.notifications.viewOrder")}
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          ) : null}
          {links.shipmentNumber ? (
            <Link
              href="/account/deliveries"
              className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {t("account.notifications.viewDelivery", { number: links.shipmentNumber })}
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
