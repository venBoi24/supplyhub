import { ArrowUpRight, MapPin, Package, Store, Wallet } from "lucide-react";
import Link from "next/link";

import { ShipmentStatusBadge } from "@/components/delivery/shipment-status-badge";
import { formatMoney } from "@/features/catalog/money";
import type { ShipmentStatus } from "@/generated/prisma/enums";
import type { Translator } from "@/i18n/dictionary";
import { cn } from "@/lib/utils/cn";

export function formatDeliveryFee(
  fee: { toString(): string },
  currency: string,
  locale = "en-US",
): string {
  const value = fee.toString();
  const [whole = "0", fraction = ""] = value.split(".");
  const cents = Number(whole) * 100 + Number(`${fraction}00`.slice(0, 2));
  return formatMoney(cents, currency, locale);
}

export function CourierDeliveryCard({
  shipmentId,
  shipmentNumber,
  orderNumber,
  vendorName,
  pickupCity,
  dropoffCity,
  dropoffRegion,
  status,
  fee,
  currency,
  locale,
  dateLabel,
  packageLabel,
  t,
  className,
}: {
  shipmentId: string;
  shipmentNumber: string;
  orderNumber?: string | null;
  vendorName: string;
  pickupCity?: string | null;
  dropoffCity: string;
  dropoffRegion?: string | null;
  status: ShipmentStatus;
  fee?: { toString(): string } | null;
  currency?: string | null;
  locale?: string;
  dateLabel?: string | null;
  packageLabel?: string | null;
  t: Translator;
  className?: string;
}) {
  return (
    <Link
      href={`/courier/shipments/${shipmentId}`}
      className={cn(
        "group block rounded-2xl border border-border/70 bg-surface-muted/40 p-4 transition-all duration-200 hover:border-accent/45 hover:bg-surface-muted/70 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold tracking-wide tabular-nums">
              <Package className="size-3.5 text-accent" aria-hidden="true" />
              {shipmentNumber}
            </span>
            {orderNumber ? (
              <span className="text-[0.6875rem] text-muted-foreground">{orderNumber}</span>
            ) : null}
          </div>
          <p className="mt-1.5 truncate text-xs text-muted-foreground">{vendorName}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <ShipmentStatusBadge status={status} t={t} />
          <ArrowUpRight
            className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-accent"
            aria-hidden="true"
          />
        </div>
      </div>

      <div className="mt-3 grid gap-2 rounded-xl border border-border/50 bg-surface-sunken/45 px-3 py-2.5 text-xs">
        <div className="flex items-start gap-2">
          <Store className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="min-w-0">
            <span className="block text-[0.625rem] font-medium tracking-[0.12em] text-muted-foreground uppercase">
              {t("delivery.courierApp.deliveries.pickup")}
            </span>
            <span className="font-medium">{pickupCity || vendorName}</span>
          </span>
        </div>
        <div className="flex items-start gap-2">
          <MapPin className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="min-w-0">
            <span className="block text-[0.625rem] font-medium tracking-[0.12em] text-muted-foreground uppercase">
              {t("delivery.courierApp.deliveries.destination")}
            </span>
            <span className="font-medium text-foreground">
              {dropoffCity}
              {dropoffRegion ? `, ${dropoffRegion}` : ""}
            </span>
          </span>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="flex items-center gap-1.5 font-medium tabular-nums">
          <Wallet className="size-3.5" aria-hidden="true" />
          {fee != null && currency
            ? formatDeliveryFee(fee, currency, locale)
            : t("delivery.courierApp.deliveries.fee")}
        </span>
        <span className="flex flex-wrap items-center gap-x-2 text-[0.6875rem] text-muted-foreground">
          {packageLabel ? <span>{packageLabel}</span> : null}
          {dateLabel ? <span className="tabular-nums">{dateLabel}</span> : null}
        </span>
      </div>
    </Link>
  );
}
