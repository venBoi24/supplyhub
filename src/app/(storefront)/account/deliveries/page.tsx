import type { Metadata } from "next";
import { ArrowRight, FlaskConical, Truck } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { RefreshTrackingButton } from "@/components/delivery/refresh-tracking-button";
import { ShipmentStatusBadge } from "@/components/delivery/shipment-status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { decimalToCents, formatMoney } from "@/features/catalog/money";
import { buyerVehicle, vehiclePlate } from "@/features/delivery/shipment-location";
import {
  AVAILABILITY_LABEL_KEYS,
  PROVIDER_TYPE_LABEL_KEYS,
  VEHICLE_TYPE_LABEL_KEYS,
  availabilityTone,
} from "@/features/delivery/status";
import { initialsFor } from "@/lib/utils/initials";
import { listBuyerShipments } from "@/server/delivery/queries";
import { requireActor } from "@/server/auth/guards";
import { getServerI18n, type ServerI18n } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.buyer.title"),
    description: t("delivery.buyer.intro"),
    robots: { index: false, follow: false },
  };
}

export default function BuyerDeliveriesPage() {
  return (
    <Suspense fallback={<DeliveriesSkeleton />}>
      <DeliveriesContent />
    </Suspense>
  );
}

async function DeliveriesContent() {
  const [{ t, formatDate, formatTime }, actor] = await Promise.all([
    getServerI18n(),
    requireActor("/account/deliveries"),
  ]);
  const shipments = await listBuyerShipments(actor.id);

  return (
    <div>
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-6">
        <div className="min-w-0">
          <p className="eyebrow text-muted-foreground">{t("delivery.buyer.eyebrow")}</p>
          <h1 className="mt-3 font-display text-2xl leading-none font-medium tracking-[-0.04em] sm:text-3xl">
            {t("delivery.buyer.title")}
          </h1>
          <p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground">
            {t("delivery.buyer.intro")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {process.env.NODE_ENV !== "production" ? (
            <Button asChild variant="secondary" size="sm">
              <Link href="/account/deliveries/preview">
                <FlaskConical className="size-4" aria-hidden="true" />
                {t("delivery.preview.buyer.pageTitle")}
              </Link>
            </Button>
          ) : null}
          <RefreshTrackingButton />
          <Button asChild variant="secondary" size="sm">
            <Link href="/account/orders">{t("delivery.buyer.viewOrders")}</Link>
          </Button>
        </div>
      </header>

      <div className="mt-6">
        {shipments.length === 0 ? (
          <EmptyState
            icon={<Truck className="size-5" aria-hidden="true" />}
            title={t("delivery.buyer.emptyTitle")}
            description={t("delivery.buyer.emptyBody")}
          >
            <Button asChild>
              <Link href="/products">{t("common.browseCatalog")}</Link>
            </Button>
          </EmptyState>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
            {shipments.map((shipment) => (
              <li key={shipment.id}>
                <ShipmentRow shipment={shipment} i18n={{ t, formatDate, formatTime }} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

type BuyerShipmentRow = Awaited<ReturnType<typeof listBuyerShipments>>[number];

function ShipmentRow({
  shipment,
  i18n,
}: {
  shipment: BuyerShipmentRow;
  i18n: Pick<ServerI18n, "t" | "formatDate" | "formatTime">;
}) {
  const { t, formatDate, formatTime } = i18n;
  // Latest attempt, but only a live one or the courier of a finished delivery is shown;
  // a lapsed offer during an active search is not "who is delivering".
  const latestAssignment = shipment.assignments[0] ?? null;
  const courier =
    latestAssignment?.isActive || shipment.status === "DELIVERED"
      ? (latestAssignment?.courier ?? null)
      : null;
  const vehicle = buyerVehicle(shipment.vehicle, courier?.vehicles[0]);
  const deliveredAt = shipment.status === "DELIVERED" ? shipment.deliveredAt : null;

  return (
    <Link
      href={`/account/deliveries/${shipment.id}`}
      className="flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-5 transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none sm:px-6"
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-medium tabular-nums">{shipment.shipmentNumber}</p>
          <ShipmentStatusBadge status={shipment.status} t={t} />
          <Badge tone="neutral">{t(PROVIDER_TYPE_LABEL_KEYS[shipment.providerType])}</Badge>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          {t("delivery.buyer.lineSummary", {
            vendor: shipment.vendor.name,
            order: shipment.order.orderNumber,
            date: formatDate(shipment.updatedAt),
          })}
        </p>

        {courier ? (
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
            <span
              aria-hidden="true"
              className="grid size-8 shrink-0 place-items-center rounded-[5px] border border-accent/30 bg-accent-soft font-display text-[0.6875rem] font-semibold text-accent"
            >
              {initialsFor(courier.legalName)}
            </span>
            <span className="max-w-full truncate text-sm font-medium">{courier.legalName}</span>
            <Badge tone={availabilityTone(courier.availability)}>
              {t(AVAILABILITY_LABEL_KEYS[courier.availability])}
            </Badge>
            {vehicle ? (
              <span className="text-xs text-muted-foreground">
                {t(VEHICLE_TYPE_LABEL_KEYS[vehicle.type])}
                {vehiclePlate(vehicle) ? ` · ${vehiclePlate(vehicle)}` : ""}
              </span>
            ) : null}
          </div>
        ) : (
          <p className="mt-2 text-xs text-muted-foreground">{t("delivery.buyer.noCourier")}</p>
        )}

        {deliveredAt ? (
          <p className="mt-1 text-xs text-muted-foreground">
            {t("delivery.buyer.deliveredNotice", { date: formatDate(deliveredAt) })}
          </p>
        ) : shipment.pickedUpAt ? (
          <p className="mt-1 text-xs text-muted-foreground">
            {t("delivery.buyer.pickedUpAt", {
              date: formatDate(shipment.pickedUpAt),
              time: formatTime(shipment.pickedUpAt),
            })}
          </p>
        ) : shipment.readyForPickupAt ? (
          <p className="mt-1 text-xs text-muted-foreground">
            {t("delivery.buyer.readyForPickupAt", {
              date: formatDate(shipment.readyForPickupAt),
              time: formatTime(shipment.readyForPickupAt),
            })}
          </p>
        ) : null}
      </div>
      <div className="flex items-center gap-4">
        <p className="text-sm font-medium tabular-nums">
          {formatMoney(decimalToCents(shipment.deliveryFee), shipment.currency)}
        </p>
        <ArrowRight className="size-4 text-muted-foreground" aria-hidden="true" />
      </div>
    </Link>
  );
}

async function DeliveriesSkeleton() {
  const { t } = await getServerI18n();
  return (
    <div>
      <div role="status" aria-label={t("common.loading")}>
        <div className="border-b border-border pb-6">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="mt-4 h-9 w-64 max-w-full" />
          <Skeleton className="mt-4 h-4 w-full max-w-lg" />
        </div>
        <div className="mt-6 space-y-px">
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="mt-3 h-24 w-full rounded-xl" />
          <Skeleton className="mt-3 h-24 w-full rounded-xl" />
        </div>
      </div>
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
