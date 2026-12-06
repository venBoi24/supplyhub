import { Map as MapIcon, Phone, Truck } from "lucide-react";

import type { ShipmentMapMarker } from "@/components/delivery/shipment-location-map";
import { ShipmentLocationMap } from "@/components/delivery/shipment-location-map";
import { Badge } from "@/components/ui/badge";
import {
  vehicleLabel,
  vehiclePlate,
  type BuyerVehicleSummary,
} from "@/features/delivery/shipment-location";
import {
  AVAILABILITY_LABEL_KEYS,
  VEHICLE_TYPE_LABEL_KEYS,
  availabilityTone,
} from "@/features/delivery/status";
import { initialsFor } from "@/lib/utils/initials";
import type { Translator } from "@/i18n/dictionary";
import { getServerI18n } from "@/i18n/server";
import type { CourierAvailability } from "@/generated/prisma/enums";

export interface BuyerCourier {
  name: string;
  phone: string | null;
  availability: CourierAvailability;
  region: string;
  district: string;
}

export interface BuyerCompany {
  name: string;
  phone: string | null;
}

/**
 * Everything the buyer is allowed to know about who is carrying their parcel: the courier's
 * identity, their online state, the vehicle registered for the job, and the real coordinates
 * stored on the shipment. Each block disappears when the column behind it is null — nothing is
 * padded with placeholder plates, estimated positions or invented progress.
 */
export async function BuyerCourierCard({
  shipmentNumber,
  providerLabel,
  courier,
  company,
  vehicle,
  points,
}: {
  shipmentNumber: string;
  providerLabel: string;
  courier: BuyerCourier | null;
  company: BuyerCompany | null;
  vehicle: BuyerVehicleSummary | null;
  points: ShipmentMapMarker[];
}) {
  const { t } = await getServerI18n();

  return (
    <>
      <section
        aria-labelledby="courier-heading"
        className="rounded-xl border border-border bg-surface p-6 sm:p-8"
      >
        <div className="flex items-center gap-2">
          <Truck className="size-4 text-muted-foreground" aria-hidden="true" />
          <h2 id="courier-heading" className="eyebrow text-muted-foreground">
            {t("delivery.buyer.driverHeading")}
          </h2>
        </div>

        {courier ? (
          <>
            <div className="mt-5 flex items-start gap-3">
              <span
                aria-hidden="true"
                className="grid size-11 shrink-0 place-items-center rounded-[5px] border border-accent/30 bg-accent-soft font-display text-sm font-semibold text-accent"
              >
                {initialsFor(courier.name)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-display text-sm leading-tight font-medium tracking-[-0.02em]">
                  {courier.name}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <Badge tone={availabilityTone(courier.availability)}>
                    {t(AVAILABILITY_LABEL_KEYS[courier.availability])}
                  </Badge>
                  {vehicle ? (
                    <Badge tone="neutral">{t(VEHICLE_TYPE_LABEL_KEYS[vehicle.type])}</Badge>
                  ) : null}
                </div>
                {courier.region ? (
                  <p className="mt-2 text-xs text-muted-foreground">
                    {[courier.region, courier.district].filter(Boolean).join(", ")}
                  </p>
                ) : null}
              </div>
            </div>

            <dl className="mt-5 space-y-3 border-t border-border pt-5 text-sm">
              <Row label={t("delivery.buyer.providerLabel")} value={providerLabel} />
              <VehicleRow vehicle={vehicle} t={t} />
              {courier.phone ? (
                <div className="flex items-baseline justify-between gap-4">
                  <dt className="text-muted-foreground">{t("delivery.common.phone")}</dt>
                  <dd className="text-right">
                    <a
                      href={`tel:${courier.phone}`}
                      className="inline-flex items-center gap-1.5 rounded-sm font-medium tabular-nums transition-colors hover:text-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                      <Phone className="size-3.5" aria-hidden="true" />
                      {courier.phone}
                    </a>
                  </dd>
                </div>
              ) : null}
            </dl>
          </>
        ) : company ? (
          <dl className="mt-4 space-y-3 text-sm">
            <Row label={t("delivery.buyer.providerLabel")} value={providerLabel} />
            <Row label={t("delivery.common.companyName")} value={company.name} />
            {company.phone ? (
              <Row label={t("delivery.common.phone")} value={company.phone} tabular />
            ) : null}
          </dl>
        ) : (
          <div className="mt-5 flex items-start gap-3 rounded-xl border border-dashed border-border bg-surface-muted/70 p-4">
            <Truck className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-sm font-medium">{t("delivery.buyer.driverEmptyTitle")}</p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                {t("delivery.buyer.driverEmptyBody")}
              </p>
            </div>
          </div>
        )}
      </section>

      {points.length > 0 ? (
        <section
          aria-labelledby="map-heading"
          className="rounded-xl border border-border bg-surface p-6 sm:p-8"
        >
          <div className="flex items-center gap-2">
            <MapIcon className="size-4 text-muted-foreground" aria-hidden="true" />
            <h2 id="map-heading" className="eyebrow text-muted-foreground">
              {t("delivery.buyer.mapHeading")}
            </h2>
          </div>
          <ShipmentLocationMap
            className="mt-4"
            ariaLabel={t("delivery.buyer.mapAriaLabel", { number: shipmentNumber })}
            markers={points}
          />
          <p className="mt-3 text-xs leading-5 text-muted-foreground">
            {t("delivery.buyer.mapNote")}
          </p>
        </section>
      ) : null}
    </>
  );
}

/** The plate lives on the vehicle record; an absent one is stated, never faked. */
function VehicleRow({ vehicle, t }: { vehicle: BuyerVehicleSummary | null; t: Translator }) {
  const label =
    vehicle && vehicleLabel(vehicle) ? vehicleLabel(vehicle) : t("delivery.common.vehicleType");

  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right">
        {vehicle && vehiclePlate(vehicle) ? (
          <span className="font-mono text-xs font-semibold tracking-[0.08em] uppercase">
            {vehiclePlate(vehicle)}
          </span>
        ) : (
          <span className="text-muted-foreground">
            {vehicle ? t("delivery.buyer.noPlate") : t("delivery.buyer.noVehicle")}
          </span>
        )}
      </dd>
    </div>
  );
}

function Row({ label, value, tabular }: { label: string; value: string; tabular?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={`text-right font-medium${tabular ? "tabular-nums" : ""}`}>{value}</dd>
    </div>
  );
}
