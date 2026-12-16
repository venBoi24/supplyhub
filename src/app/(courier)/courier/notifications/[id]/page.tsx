import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight, Inbox } from "lucide-react";
import { z } from "zod";

import {
  CourierPageHeader,
  CourierPanel,
  CourierPanelHeading,
} from "@/components/delivery/courier-ui";
import { Button } from "@/components/ui/button";
import {
  getAccountNotification,
  markAccountNotificationRead,
  readNotificationLinks,
} from "@/features/account/notifications";
import {
  COURIER_GROUP_DESTINATIONS,
  courierGroupLabelKey,
  courierNotificationGroup,
} from "@/features/delivery/courier-notifications";
import { studioNotificationMessage } from "@/features/vendors/studio-notifications";
import { getServerI18n } from "@/i18n/server";
import { requireCourier } from "@/server/auth/guards";

export const instant = false;

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("delivery.courierApp.notifications.detailTitle"),
    robots: { index: false, follow: false },
  };
}

/** A path segment is untrusted input: anything that is not a notification id is simply not there. */
const paramsSchema = z.object({ id: z.string().uuid() });

/**
 * One notice, opened on its own. This is where a courier's unread row becomes read: the row is addressed by
 * the session's own id, so a link from another account's inbox reads as missing and writes nothing.
 *
 * The screen also carries the destination the inbox row used to link straight to, so opening the notice and
 * getting to the work are one sequence instead of two competing paths through the inbox.
 */
export default async function CourierNotificationDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const parsed = paramsSchema.safeParse(await params);
  if (!parsed.success) {
    notFound();
  }

  const [{ t, formatDate, formatTime }, { actor }] = await Promise.all([
    getServerI18n(),
    requireCourier("/courier/notifications"),
  ]);

  const row = await getAccountNotification(actor.id, parsed.data.id);
  if (!row) {
    notFound();
  }

  // Opening the notice is the read, and only the unread rows are touched, so a reload writes nothing.
  if (!row.readAt) {
    await markAccountNotificationRead(actor.id, row.id);
  }

  const group = courierNotificationGroup(row.type);
  const groupLabel = t(courierGroupLabelKey(group));
  const message = studioNotificationMessage(t, row, groupLabel);
  const links = readNotificationLinks(row.data);
  const reference = links.shipmentNumber ?? links.orderNumber;
  const destination = COURIER_GROUP_DESTINATIONS[group];

  return (
    <>
      <Link
        href="/courier/notifications"
        className="mb-4 inline-flex min-h-9 items-center gap-1.5 rounded-md text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <ArrowLeft className="size-3.5" aria-hidden="true" />
        {t("delivery.courierApp.notifications.back")}
      </Link>

      <CourierPageHeader
        eyebrow={groupLabel}
        title={message.title}
        description={message.body ?? undefined}
      />

      <CourierPanel className="overflow-hidden">
        <CourierPanelHeading
          icon={Inbox}
          title={t("delivery.courierApp.notifications.whereToGo")}
        />
        <div className="px-4 py-4 sm:px-5">
          <p className="font-mono text-[0.6875rem] text-muted-foreground tabular-nums">
            {t("delivery.courierApp.notifications.receivedAt", {
              date: formatDate(row.createdAt),
              time: formatTime(row.createdAt),
            })}
          </p>
          {reference ? (
            <p className="mt-1 font-mono text-[0.6875rem] tracking-tight text-muted-foreground">
              {reference}
            </p>
          ) : null}

          <Button asChild size="sm" className="mt-4">
            <Link href={destination}>
              {t("delivery.courierApp.notifications.continue", { group: groupLabel })}
              <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </CourierPanel>
    </>
  );
}
