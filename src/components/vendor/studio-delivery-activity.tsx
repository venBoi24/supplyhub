import Link from "next/link";

import { ShipmentStatusBadge } from "@/components/delivery/shipment-status-badge";
import { StudioPanel } from "@/components/vendor/studio-panel";
import type { listVendorRecentActivity } from "@/server/delivery/queries";
import { getServerI18n } from "@/i18n/server";

type ActivityEvent = Awaited<ReturnType<typeof listVendorRecentActivity>>[number];

/**
 * What happened to this shop's parcels, newest first.
 *
 * A timeline rather than another table: the useful fact in a status change is the *move*, so each row
 * shows where the shipment came from and where it went, on one spine, beside the moment it happened.
 * Rows link to the shipment's own page, which is where a seller reads the handover and the tracking.
 */
export async function StudioDeliveryActivity({
  events,
  take = 6,
}: {
  events: readonly ActivityEvent[];
  take?: number;
}) {
  const { t, formatDate, formatTime } = await getServerI18n();
  const rows = events.slice(0, take);

  return (
    <StudioPanel
      id="studio-delivery-activity-heading"
      eyebrow={t("studio.activity.eyebrow")}
      title={t("studio.activity.title")}
      action={
        <Link
          href="/vendor/deliveries"
          className="rounded-sm text-xs font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          {t("common.viewAll")}
        </Link>
      }
    >
      {rows.length === 0 ? (
        <p className="text-xs leading-5 text-muted-foreground">{t("studio.activity.empty")}</p>
      ) : (
        <ol className="relative space-y-0.5 ps-4">
          {/* The spine sits in the padding the list reserves, so it never crosses a number or a badge. */}
          <span
            aria-hidden="true"
            className="absolute inset-y-2 start-[0.3125rem] w-px bg-border"
          />
          {rows.map((event) => (
            <li key={event.id} className="relative">
              <span
                aria-hidden="true"
                className="absolute -start-[1.0625rem] top-4 size-2 rounded-full border border-border-strong bg-surface"
              />
              <Link
                href={`/vendor/deliveries/${event.shipment.id}`}
                className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg px-2 py-2.5 transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
              >
                <span className="font-mono text-xs font-medium tabular-nums">
                  {event.shipment.shipmentNumber}
                </span>
                {event.fromStatus ? (
                  <span className="flex items-center gap-1">
                    <ShipmentStatusBadge status={event.fromStatus} t={t} className="opacity-55" />
                    <span aria-hidden="true" className="text-muted-foreground">
                      →
                    </span>
                  </span>
                ) : null}
                <ShipmentStatusBadge status={event.toStatus} t={t} />
                <span className="ms-auto font-mono text-[0.625rem] text-muted-foreground tabular-nums">
                  {formatDate(event.createdAt)} · {formatTime(event.createdAt)}
                </span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </StudioPanel>
  );
}
