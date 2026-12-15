import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, ExternalLink, Package, ShoppingBag } from "lucide-react";
import { z } from "zod";

import { StudioPageHead } from "@/components/vendor/studio-page-head";
import { StudioPanel } from "@/components/vendor/studio-panel";
import {
  getAccountNotification,
  markAccountNotificationRead,
  readNotificationLinks,
} from "@/features/account/notifications";
import { resolveStudioNotificationTargets } from "@/features/vendors/studio-notification-targets";
import {
  studioNotificationGroup,
  studioNotificationMessage,
} from "@/features/vendors/studio-notifications";
import { getVendorForOwner } from "@/features/vendors/queries";
import { getServerI18n } from "@/i18n/server";
import { requireActor } from "@/server/auth/guards";

export const instant = false;

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("studio.notifications.detailTitle"),
    robots: { index: false, follow: false },
  };
}

/** A path segment is untrusted input: anything that is not a notification id is simply not there. */
const paramsSchema = z.object({ id: z.string().uuid() });

export default async function StudioNotificationDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const parsed = paramsSchema.safeParse(await params);
  if (!parsed.success) {
    notFound();
  }

  const [{ t, formatDate: fmtDate, formatTime: fmtTime }, actor] = await Promise.all([
    getServerI18n(),
    requireActor("/vendor/notifications"),
  ]);

  const row = await getAccountNotification(actor.id, parsed.data.id);
  if (!row) {
    notFound();
  }

  // Opening the notice is the read. `readAt` is only ever set from the session's own id, so a link to
  // someone else's notification reads as missing above and writes nothing here.
  if (!row.readAt) {
    await markAccountNotificationRead(actor.id, row.id);
  }

  const group = studioNotificationGroup(row.type);
  const groupLabel = t(`studio.notifications.groups.${group}`);
  const message = studioNotificationMessage(t, row, groupLabel);
  const links = readNotificationLinks(row.data);
  const vendor = await getVendorForOwner(actor.id);

  // A reference in the message becomes a jump only once it has been proved to belong to this shop.
  const targets = vendor
    ? await resolveStudioNotificationTargets({
        vendorId: vendor.id,
        shipmentNumber: links.shipmentNumber,
        orderNumber: links.orderNumber,
      })
    : {};

  const jumps = [
    targets.vendorOrderId
      ? {
          href: `/vendor/orders/${targets.vendorOrderId}`,
          label: t("studio.notifications.openOrder"),
          icon: ShoppingBag,
          reference: links.orderNumber,
        }
      : null,
    targets.shipmentId
      ? {
          href: `/vendor/deliveries/${targets.shipmentId}`,
          label: t("studio.notifications.openShipment"),
          icon: Package,
          reference: links.shipmentNumber,
        }
      : null,
  ].filter((jump): jump is NonNullable<typeof jump> => jump !== null);

  return (
    <>
      <Link
        href="/vendor/notifications"
        className="mb-4 inline-flex min-h-9 items-center gap-1.5 rounded-md text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <ArrowLeft className="size-3.5" aria-hidden="true" />
        {t("studio.notifications.back")}
      </Link>

      <StudioPageHead
        title={message.title}
        description={message.body ?? groupLabel}
        note={t("studio.notifications.receivedAt", {
          date: fmtDate(row.createdAt),
          time: fmtTime(row.createdAt),
        })}
      />

      <StudioPanel
        id="studio-notification-detail-heading"
        eyebrow={groupLabel}
        title={t("studio.notifications.whereToGo")}
        bodyClassName="p-0"
      >
        {jumps.length === 0 ? (
          <p className="px-4 py-5 text-xs leading-5 text-muted-foreground sm:px-5">
            {t("studio.notifications.noJump")}
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {jumps.map((jump) => {
              const Icon = jump.icon;
              return (
                <li key={jump.href}>
                  <Link
                    href={jump.href}
                    className="flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset sm:px-5"
                  >
                    <span
                      aria-hidden="true"
                      className="grid size-9 shrink-0 place-items-center rounded-md bg-accent-soft text-accent"
                    >
                      <Icon className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{jump.label}</span>
                      {jump.reference ? (
                        <span className="mt-0.5 block font-mono text-[0.6875rem] text-muted-foreground tabular-nums">
                          {jump.reference}
                        </span>
                      ) : null}
                    </span>
                    <ExternalLink
                      className="size-4 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </StudioPanel>
    </>
  );
}
