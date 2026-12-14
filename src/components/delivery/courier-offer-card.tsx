import { Clock3, MapPin, Package, Truck } from "lucide-react";

import { CourierOfferActions } from "@/components/delivery/courier-offer-actions";
import { OfferCountdown } from "@/components/delivery/offer-countdown";
import { formatDeliveryFee } from "@/components/delivery/courier-delivery-card";
import type { listCourierOffers } from "@/server/delivery/queries";
import type { Translator } from "@/i18n/dictionary";
import { cn } from "@/lib/utils/cn";

/**
 * One standing offer, as the server saw it: the reference, who is picking up, where the parcel goes, the
 * fee the courier collects, and the seconds the backend gave them to answer. Distance and travel time are
 * not stored on an offer, so this card does not show any — an accepted job gets its route on the next
 * screen, from the coordinates the shipment actually carries.
 */
export function CourierOfferCard({
  offer,
  expired,
  t,
  locale,
}: {
  offer: Awaited<ReturnType<typeof listCourierOffers>>[number];
  expired: boolean;
  t: Translator;
  locale: string;
}) {
  const shipment = offer.shipment;

  return (
    <li
      className={cn(
        "rounded-[1.25rem] border p-4 transition-colors sm:p-5",
        expired ? "border-border/50 bg-surface-sunken/30" : "border-border/70 bg-surface-sunken/45",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-sm font-semibold tracking-wide tabular-nums">
            {shipment.shipmentNumber}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {shipment.vendor.name} · {shipment.order.orderNumber}
          </p>
        </div>
        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1",
            expired
              ? "border-border/60 text-muted-foreground"
              : "border-warning/25 bg-warning/10 text-warning",
          )}
        >
          <Clock3 className="size-3.5" aria-hidden="true" />
          {offer.expiresAt ? (
            expired ? (
              <span className="text-[0.6875rem] font-medium">
                {t("delivery.courierApp.deliveries.expired")}
              </span>
            ) : (
              <OfferCountdown
                expiresAt={offer.expiresAt.toISOString()}
                labelKey="delivery.courierApp.deliveries.expiresIn"
              />
            )
          ) : (
            /** A seller who assigns their own driver leaves the clock unset; only matched offers lapse. */
            <span className="text-[0.6875rem] font-medium">
              {t("delivery.courierApp.offers.openEnded")}
            </span>
          )}
        </span>
      </div>

      <div className="mt-3 grid gap-2 rounded-xl border border-border/50 bg-surface-sunken/40 px-3 py-2.5 text-xs sm:grid-cols-2">
        <div className="flex items-start gap-2">
          <Truck className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="min-w-0">
            <span className="block text-[0.625rem] font-medium tracking-[0.12em] text-muted-foreground uppercase">
              {t("delivery.courierApp.deliveries.pickup")}
            </span>
            <span className="font-medium">{shipment.pickupCity ?? shipment.vendor.name}</span>
            {shipment.pickupAddressLine1 ? (
              <span className="mt-0.5 block text-[0.6875rem] leading-4 text-muted-foreground">
                {shipment.pickupAddressLine1}
              </span>
            ) : null}
          </span>
        </div>
        <div className="flex items-start gap-2">
          <MapPin className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="min-w-0">
            <span className="block text-[0.625rem] font-medium tracking-[0.12em] text-muted-foreground uppercase">
              {t("delivery.courierApp.deliveries.destination")}
            </span>
            <span className="font-medium">
              {shipment.dropoffCity}
              {shipment.dropoffRegion ? `, ${shipment.dropoffRegion}` : ""}
            </span>
            {shipment.dropoffAddressLine1 ? (
              <span className="mt-0.5 block text-[0.6875rem] leading-4 text-muted-foreground">
                {shipment.dropoffAddressLine1}
              </span>
            ) : null}
          </span>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs">
        <p className="font-medium tabular-nums">
          {formatDeliveryFee(shipment.deliveryFee, shipment.currency, locale)}
        </p>
        <span className="inline-flex items-center gap-1.5 text-muted-foreground">
          <Package className="size-3.5" aria-hidden="true" />
          {t("delivery.common.packages", { count: shipment.packageCount })}
        </span>
        {offer.note ? (
          <span className="text-muted-foreground">
            {t("delivery.courierApp.offers.note", { note: offer.note })}
          </span>
        ) : null}
      </div>

      {expired ? (
        <p className="mt-3 rounded-xl border border-border/60 bg-surface-sunken/40 px-3 py-2.5 text-xs leading-5 text-muted-foreground">
          {t("delivery.courierApp.offers.expiredBody")}
        </p>
      ) : (
        <div className="mt-4">
          <CourierOfferActions assignmentId={offer.id} shipmentId={shipment.id} />
        </div>
      )}
    </li>
  );
}
