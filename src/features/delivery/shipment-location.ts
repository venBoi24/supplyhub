/**
 * Buyer-facing shipment location helpers.
 *
 * Every value returned here is read straight out of columns that already exist on `Shipment`
 * and `CourierProfile`. Nothing is estimated, interpolated along a route, or replayed from a
 * demo fixture: when a coordinate is missing the map just receives fewer points, and the
 * caller shows the address text instead.
 */

import type { VehicleType } from "@/generated/prisma/enums";

/** Prisma hands back a `Decimal`; a plain number is what Leaflet wants. */
type DecimalLike = { toString(): string } | number | string | null | undefined;

export interface Coordinate {
  latitude: number;
  longitude: number;
}

export interface CourierLocationSource {
  locationConsentAt: Date | null;
  lastLatitude: DecimalLike;
  lastLongitude: DecimalLike;
  lastLocationAt: Date | null;
}

export interface ShipmentLocationSource {
  pickupLatitude: DecimalLike;
  pickupLongitude: DecimalLike;
  dropoffLatitude: DecimalLike;
  dropoffLongitude: DecimalLike;
  /** The courier on the active assignment, or null while nobody has taken the load. */
  courier: CourierLocationSource | null;
}

export type ShipmentMapPointId = "pickup" | "dropoff" | "courier";

export interface ShipmentMapPoint extends Coordinate {
  id: ShipmentMapPointId;
  /** Present only for the courier marker, so the UI can date the sighting. */
  observedAt: Date | null;
}

export interface BuyerVehicleSummary {
  type: VehicleType;
  make: string | null;
  model: string | null;
  plateNumber: string | null;
  countryCode: string | null;
}

const MAX_COORDINATE_DECIMALS = 7;

/**
 * Converts a stored decimal to a finite lat/lng pair. Out-of-range or unparseable values are
 * treated as missing rather than clamped, because a silently corrected coordinate would show
 * the buyer a place their parcel never was.
 */
export function toCoordinate(latitude: DecimalLike, longitude: DecimalLike): Coordinate | null {
  const lat = toDegrees(latitude);
  const lng = toDegrees(longitude);
  if (lat === null || lng === null) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { latitude: lat, longitude: lng };
}

function toDegrees(value: DecimalLike): number | null {
  if (value === null || value === undefined) return null;
  // `Number("")` is 0, which would quietly plot the equator instead of nothing.
  const text = (typeof value === "number" ? String(value) : value.toString()).trim();
  if (!text) return null;
  const parsed = Number(text);
  if (!Number.isFinite(parsed)) return null;
  return Number(parsed.toFixed(MAX_COORDINATE_DECIMALS));
}

/**
 * A courier's stored position is only shareable with the buyer while the courier has granted
 * location consent. Without consent, or without a stored fix, there is nothing to plot.
 */
export function courierLastKnownPosition(
  courier: CourierLocationSource | null,
): (Coordinate & { observedAt: Date | null }) | null {
  if (!courier || !courier.locationConsentAt) return null;
  const point = toCoordinate(courier.lastLatitude, courier.lastLongitude);
  return point ? { ...point, observedAt: courier.lastLocationAt } : null;
}

/**
 * The real points a buyer may see on the map, in pickup → dropoff → courier order. An empty
 * array means the shipment carries no usable coordinates and no map should be rendered.
 */
export function shipmentMapPoints(source: ShipmentLocationSource): ShipmentMapPoint[] {
  const points: ShipmentMapPoint[] = [];

  const pickup = toCoordinate(source.pickupLatitude, source.pickupLongitude);
  if (pickup) points.push({ id: "pickup", ...pickup, observedAt: null });

  const dropoff = toCoordinate(source.dropoffLatitude, source.dropoffLongitude);
  if (dropoff) points.push({ id: "dropoff", ...dropoff, observedAt: null });

  const courier = courierLastKnownPosition(source.courier);
  if (courier) {
    points.push({
      id: "courier",
      latitude: courier.latitude,
      longitude: courier.longitude,
      observedAt: courier.observedAt,
    });
  }

  return points;
}

/**
 * The vehicle that actually carries the parcel: the one stamped on the shipment, falling back
 * to the courier's own active vehicle. Null when neither record has one.
 */
export function buyerVehicle(
  shipmentVehicle: BuyerVehicleSummary | null | undefined,
  courierVehicle: BuyerVehicleSummary | null | undefined,
): BuyerVehicleSummary | null {
  return shipmentVehicle ?? courierVehicle ?? null;
}

/** "Toyota Hilux · GXA 123A" style label, built only from the parts that exist. */
export function vehicleLabel(vehicle: BuyerVehicleSummary): string {
  return [vehicle.make, vehicle.model].filter((part): part is string => Boolean(part)).join(" ");
}

export function vehiclePlate(vehicle: BuyerVehicleSummary): string | null {
  return vehicle.plateNumber?.trim() || null;
}
