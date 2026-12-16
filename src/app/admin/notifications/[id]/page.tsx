import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ExternalLink, Inbox, Package, ShieldCheck, Store, Truck } from "lucide-react";
import { z } from "zod";

import {
  getAccountNotification,
  markAccountNotificationRead,
} from "@/features/account/notifications";
import { adminNotificationGroup } from "@/features/admin/notifications";
import { resolveAdminNotificationTargets } from "@/features/admin/notification-targets";
import { studioNotificationMessage } from "@/features/vendors/studio-notifications";
import { getServerI18n } from "@/i18n/server";
import { requireAdmin } from "@/server/auth/guards";

import { BackLink, Empty, Section } from "../../delivery/_ui/panels";

export const instant = false;

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("admin.notifications.detailTitle"),
    robots: { index: false, follow: false },
  };
}

/** A path segment is untrusted input: anything that is not a notification id is simply not there. */
const paramsSchema = z.object({ id: z.string().uuid() });

export default async function AdminNotificationDetailPage({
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
    requireAdmin(),
  ]);

  // Addressed by the session's own id, so a notice belonging to another account reads as missing.
  const row = await getAccountNotification(actor.id, parsed.data.id);
  if (!row) {
    notFound();
  }

  // Opening the notice is the read. `readAt` is only ever set from this id, and only while the row is
  // still unread, so a reload writes nothing.
  if (!row.readAt) {
    await markAccountNotificationRead(actor.id, row.id);
  }

  const group = adminNotificationGroup(row.type);
  const groupLabel = t(`admin.notifications.groups.${group}`);
  const message = studioNotificationMessage(t, row, groupLabel);
  const targets = await resolveAdminNotificationTargets(row.data);

  // A reference becomes a jump only after `resolveAdminNotificationTargets` has proved the record exists.
  const jumps = [
    targets.shipmentId
      ? {
          href: `/admin/delivery/shipments/${targets.shipmentId}`,
          label: t("admin.notifications.openShipment"),
          icon: Truck,
        }
      : null,
    targets.vendorId
      ? {
          href: `/admin/vendors/${targets.vendorId}`,
          label: t("admin.notifications.openVendor"),
          icon: Store,
        }
      : null,
    targets.courierId
      ? {
          href: `/admin/delivery/couriers/${targets.courierId}`,
          label: t("admin.notifications.openCourier"),
          icon: ShieldCheck,
        }
      : null,
    targets.productId
      ? {
          href: "/admin/products?status=PENDING_REVIEW",
          label: t("admin.notifications.openProduct"),
          icon: Package,
        }
      : null,
  ].filter((jump): jump is NonNullable<typeof jump> => jump !== null);

  return (
    <div className="px-4 py-6 sm:px-6 lg:px-8">
      <BackLink href="/admin/notifications" label={t("admin.notifications.back")} />

      <div className="mt-4 min-w-0">
        <p className="text-[0.6875rem] font-medium tracking-[0.08em] text-muted-foreground uppercase">
          {groupLabel}
        </p>
        <h1 className="mt-1 font-display text-2xl font-semibold tracking-[-0.03em] sm:text-[1.75rem]">
          {message.title}
        </h1>
        {message.body ? (
          <p className="mt-2 max-w-2xl text-xs leading-5 text-muted-foreground sm:text-[0.8125rem]">
            {message.body}
          </p>
        ) : null}
        <p className="mt-2 font-mono text-[0.6875rem] text-muted-foreground tabular-nums">
          {t("admin.notifications.receivedAt", {
            date: formatDate(row.createdAt),
            time: formatTime(row.createdAt),
          })}
        </p>
      </div>

      <div className="mt-5">
        <Section icon={Inbox} title={t("admin.notifications.whereToGo")}>
          {jumps.length === 0 ? (
            <Empty label={t("admin.notifications.noJump")} />
          ) : (
            <ul className="divide-y divide-border">
              {jumps.map((jump) => {
                const Icon = jump.icon;
                return (
                  <li key={jump.href}>
                    <Link
                      href={jump.href}
                      className="flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
                    >
                      <span
                        aria-hidden="true"
                        className="grid size-9 shrink-0 place-items-center rounded-md bg-accent-soft text-accent"
                      >
                        <Icon className="size-4" />
                      </span>
                      <span className="min-w-0 flex-1 text-sm font-medium">{jump.label}</span>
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
        </Section>
      </div>
    </div>
  );
}
