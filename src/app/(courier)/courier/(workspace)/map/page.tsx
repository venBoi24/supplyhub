import type { Metadata } from "next";
import {
  ArrowRight,
  ExternalLink,
  LocateFixed,
  MapPin,
  Navigation,
  Package,
  Store,
  Truck,
} from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { CourierGpsStatus } from "@/components/delivery/courier-location";
import { ShipmentLocationMap } from "@/components/delivery/shipment-location-map";
import { ShipmentStatusBadge } from "@/components/delivery/shipment-status-badge";
import {
  CourierEmptyState,
  CourierPageHeader,
  CourierPanel,
  CourierPanelHeading,
} from "@/components/delivery/courier-ui";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { isClosedDelivery, navigationTarget } from "@/features/delivery/courier-stages";
import { shipmentMapPoints, toCoordinate } from "@/features/delivery/shipment-location";
import { getServerI18n } from "@/i18n/server";
import { requireApprovedCourier } from "@/server/auth/guards";
import { getCourierShipment, listCourierShipments } from "@/server/delivery/queries";
import type { ShipmentStatus } from "@/generated/prisma/enums";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.courierApp.map.title"),
    description: t("delivery.courierApp.map.description"),
    robots: { index: false, follow: false },
  };
}

const TERMINAL: readonly ShipmentStatus[] = ["DELIVERED", "FAILED", "RETURNED", "CANCELLED"];
const LIVE_STATUSES: readonly ShipmentStatus[] = [
  "PICKED_UP",
  "IN_TRANSIT",
  "OUT_FOR_DELIVERY",
  "ARRIVED_AT_DESTINATION",
];

export default function CourierMapPage({ searchParams }: PageProps<"/courier/map">) {
  return (
    <Suspense fallback={<MapSkeleton />}>
      <MapContent searchParams={searchParams} />
    </Suspense>
  );
}

async function MapContent({
  searchParams,
}: {
  searchParams: PageProps<"/courier/map">["searchParams"];
}) {
  const [i18n, { courierId }, params] = await Promise.all([
    getServerI18n(),
    requireApprovedCourier("/courier/map"),
    searchParams,
  ]);
  const { t } = i18n;
  const shipments = await listCourierShipments(courierId);
  const activeShipments = shipments.filter((shipment) => !TERMINAL.includes(shipment.status));
  const requested = Array.isArray(params.shipment) ? params.shipment[0] : params.shipment;
  const selectedId = activeShipments.some((shipment) => shipment.id === requested)
    ? (requested as string)
    : (activeShipments[0]?.id ?? null);
  const shipment = selectedId ? await getCourierShipment(courierId, selectedId) : null;

  if (!shipment) {
    return (
      <>
        <CourierPageHeader
          eyebrow={t("delivery.courierApp.map.eyebrow")}
          title={t("delivery.courierApp.map.title")}
          description={t("delivery.courierApp.map.description")}
        />
        <CourierPanel className="overflow-hidden">
          <CourierEmptyState
            icon={Navigation}
            title={t("delivery.courierApp.map.noActiveTitle")}
            body={t("delivery.courierApp.map.noActiveBody")}
            action={
              <Button asChild>
                <Link href="/courier/deliveries">
                  {t("delivery.courierApp.map.openDeliveries")}
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
              </Button>
            }
          />
        </CourierPanel>
      </>
    );
  }

  const markers = shipmentMapPoints({
    pickupLatitude: shipment.pickupLatitude,
    pickupLongitude: shipment.pickupLongitude,
    dropoffLatitude: shipment.dropoffLatitude,
    dropoffLongitude: shipment.dropoffLongitude,
    courier: shipment.assignments[0]?.courier ?? null,
  }).map((point) => ({
    id: point.id,
    latitude: point.latitude,
    longitude: point.longitude,
    observedAt: point.observedAt ? point.observedAt.toISOString() : null,
  }));

  // The road the courier needs follows the parcel: the seller's door until pickup, the buyer's after.
  const target = navigationTarget(shipment.status);
  const destination =
    target === "pickup"
      ? toCoordinate(shipment.pickupLatitude, shipment.pickupLongitude)
      : target === "dropoff"
        ? toCoordinate(shipment.dropoffLatitude, shipment.dropoffLongitude)
        : null;
  const navigationHref = destination
    ? `https://www.google.com/maps/dir/?api=1&destination=${destination.latitude},${destination.longitude}`
    : null;
  const storedAt = markers.find((marker) => marker.id === "courier")?.observedAt ?? null;
  const active =
    LIVE_STATUSES.includes(shipment.status as (typeof LIVE_STATUSES)[number]) &&
    !shipment.deliveredAt;
  const observe = !isClosedDelivery(shipment.status);

  return (
    <>
      <CourierPageHeader
        eyebrow={t("delivery.courierApp.map.eyebrow")}
        title={t("delivery.courierApp.map.title")}
        description={t("delivery.courierApp.map.description")}
        action={<ShipmentStatusBadge status={shipment.status} t={t} />}
      />

      {activeShipments.length > 1 ? (
        <div className="mb-4">
          <p className="mb-2 text-[0.6875rem] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
            {t("delivery.courierApp.map.selectDelivery")}
          </p>
          <div className="flex flex-wrap gap-2">
            {activeShipments.map((entry) => {
              const selected = entry.id === shipment.id;
              return (
                <Link
                  key={entry.id}
                  href={`/courier/map?shipment=${entry.id}`}
                  aria-current={selected ? "page" : undefined}
                  className={
                    selected
                      ? "inline-flex min-h-11 items-center gap-2 rounded-xl border border-accent/45 bg-accent-soft px-3 font-mono text-xs font-semibold text-foreground tabular-nums focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      : "inline-flex min-h-11 items-center gap-2 rounded-xl border border-border/70 bg-surface-sunken/40 px-3 font-mono text-xs font-medium text-muted-foreground transition-colors hover:border-accent/45 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  }
                >
                  <Package className="size-3.5" aria-hidden="true" />
                  {entry.shipmentNumber}
                </Link>
              );
            })}
          </div>
        </div>
      ) : null}

      <div className="grid items-start gap-4 lg:grid-cols-[1.25fr_0.75fr]">
        <CourierPanel className="p-3 sm:p-4">
          {markers.length > 0 ? (
            <ShipmentLocationMap
              markers={markers}
              ariaLabel={t("delivery.courierApp.map.mapAria", {
                number: shipment.shipmentNumber,
              })}
            />
          ) : (
            <CourierEmptyState
              icon={MapPin}
              title={t("delivery.courierApp.map.currentJob")}
              body={t("delivery.courierApp.map.noRoutePoints")}
            />
          )}
          <p className="mt-3 px-1 text-[0.6875rem] leading-4 text-muted-foreground">
            {t("delivery.courier.mapNote")}
          </p>
        </CourierPanel>

        <div className="space-y-4">
          <CourierPanel className="overflow-hidden">
            <CourierPanelHeading
              icon={Truck}
              title={t("delivery.courierApp.map.currentJob")}
              meta={
                <span className="font-mono text-xs text-foreground tabular-nums">
                  {shipment.shipmentNumber}
                </span>
              }
            />
            <div className="space-y-3 p-4 sm:p-5">
              <p className="text-xs text-muted-foreground">
                {shipment.vendor.name} · {shipment.order.orderNumber}
              </p>

              <div className="grid gap-2.5 rounded-xl border border-border/60 bg-surface-sunken/35 p-3 text-xs">
                <div className="flex items-start gap-2.5">
                  <Store className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-[0.625rem] font-medium tracking-[0.12em] text-muted-foreground uppercase">
                      {t("delivery.courierApp.deliveries.pickup")}
                    </p>
                    <p className="mt-0.5 font-medium">{shipment.pickupName}</p>
                    <p className="leading-5 text-muted-foreground">
                      {shipment.pickupAddressLine1}
                      {shipment.pickupAddressLine2 ? `, ${shipment.pickupAddressLine2}` : ""}
                      {shipment.pickupCity ? `, ${shipment.pickupCity}` : ""}
                    </p>
                  </div>
                </div>
                <div className="h-px bg-border/60" aria-hidden="true" />
                <div className="flex items-start gap-2.5">
                  <MapPin className="mt-0.5 size-4 shrink-0 text-info" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-[0.625rem] font-medium tracking-[0.12em] text-muted-foreground uppercase">
                      {t("delivery.courierApp.deliveries.destination")}
                    </p>
                    <p className="mt-0.5 font-medium">{shipment.recipientName}</p>
                    <p className="leading-5 text-muted-foreground">
                      {shipment.dropoffAddressLine1}
                      {shipment.dropoffAddressLine2 ? `, ${shipment.dropoffAddressLine2}` : ""}
                      {`, ${shipment.dropoffCity}`}
                      {shipment.dropoffRegion ? `, ${shipment.dropoffRegion}` : ""}
                    </p>
                  </div>
                </div>
              </div>

              {navigationHref ? (
                <div className="space-y-1.5">
                  <Button asChild size="md" variant="accent" className="w-full">
                    <a href={navigationHref} target="_blank" rel="noopener noreferrer">
                      <Navigation className="size-4" aria-hidden="true" />
                      {target === "pickup"
                        ? t("delivery.courierApp.stages.navigateSeller")
                        : t("delivery.courierApp.stages.navigateBuyer")}
                      <ExternalLink className="size-3.5 opacity-70" aria-hidden="true" />
                    </a>
                  </Button>
                  <p className="text-[0.6875rem] leading-4 text-muted-foreground">
                    {t("delivery.courierApp.map.navigationHint")}
                  </p>
                </div>
              ) : (
                <p className="rounded-lg border border-warning/25 bg-warning/10 px-3 py-2 text-xs leading-5 text-warning">
                  {t("delivery.courierApp.map.noRoutePoints")}
                </p>
              )}

              <Button asChild variant="secondary" size="sm" className="w-full">
                <Link href={`/courier/shipments/${shipment.id}`}>
                  {t("delivery.courierApp.map.viewDelivery")}
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                </Link>
              </Button>
            </div>
          </CourierPanel>

          <CourierPanel className="p-4 sm:p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <LocateFixed className="size-4 text-accent" aria-hidden="true" />
              {t("delivery.courierApp.map.gpsStatus")}
            </h2>
            <div className="mt-2">
              <CourierGpsStatus
                shipmentId={shipment.id}
                publish={active}
                observe={observe}
                storedAt={storedAt}
              />
            </div>
          </CourierPanel>
        </div>
      </div>
    </>
  );
}

function MapSkeleton() {
  return (
    <div role="status" aria-label="Loading">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="mt-2 h-4 w-72 max-w-full" />
      <div className="mt-5 grid gap-4 lg:grid-cols-[1.25fr_0.75fr]">
        <Skeleton className="h-80 w-full rounded-2xl" />
        <Skeleton className="h-80 w-full rounded-2xl" />
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  );
}

export const instant = false;
