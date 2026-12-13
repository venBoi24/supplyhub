/**
 * The mock shipment behind every delivery workflow preview. It is deliberately not read from
 * the database: a preview exists to show states (an expiring offer, a one-sided handover, an
 * unverified completion code) that the live data cannot produce on demand, and it must never be
 * confused with a real record. Names, numbers and codes here are fictional.
 */
export const PREVIEW_SHIPMENT = {
  number: "SH-PREVIEW-0042",
  trackingNumber: "TRK-PREVIEW-0042",
  orderNumber: "SH-20261213-K7P2QX",
  vendor: "Mama Zawadi Studio",
  pickup: {
    name: "Mama Zawadi Studio",
    address: "Njiro Complex, Shop 14",
    city: "Arusha",
    latitude: -3.3696827,
    longitude: 36.6880794,
  },
  dropoff: {
    name: "Terri J.",
    address: "14 Njiro Road",
    city: "Arusha",
    latitude: -3.3929,
    longitude: 36.6819,
  },
  distanceKm: 4.2,
  packages: 1,
  // Amounts are minor units, like every money value in the app: TZS 3,500.00.
  feeCents: 350000,
  currency: "TZS",
  items: [
    { name: "Handwoven storage basket", quantity: 1 },
    { name: "Beeswax wrap set", quantity: 2 },
  ],
} as const;

export const PREVIEW_COURIER = {
  name: "George M.",
  phone: "+255 7•• ••• 412",
  vehicle: "Motorcycle",
  plate: "MC 412 DAR",
  rating: "4.8",
  trips: 128,
  collectionMethods: ["CASH", "MOBILE_MONEY"],
} as const;

/** A simulated ride from the shop door to the buyer's gate, used by the GPS demo. */
export const PREVIEW_ROUTE = [
  { latitude: -3.3696827, longitude: 36.6880794, accuracy: 12 },
  { latitude: -3.3741, longitude: 36.6866, accuracy: 9 },
  { latitude: -3.3789, longitude: 36.6851, accuracy: 15 },
  { latitude: -3.3836, longitude: 36.6839, accuracy: 8 },
  { latitude: -3.3884, longitude: 36.6828, accuracy: 18 },
  { latitude: -3.3929, longitude: 36.6819, accuracy: 6 },
] as const;

/** Fixed clock for the demo timeline, so server and client render the same strings. */
export const PREVIEW_CLOCK = {
  accepted: new Date("2026-12-13T08:42:00Z"),
  atPickup: new Date("2026-12-13T08:51:00Z"),
  pickedUp: new Date("2026-12-13T08:56:00Z"),
  inTransit: new Date("2026-12-13T08:58:00Z"),
  outForDelivery: new Date("2026-12-13T09:06:00Z"),
  atDestination: new Date("2026-12-13T09:14:00Z"),
  delivered: new Date("2026-12-13T09:21:00Z"),
  failed: new Date("2026-12-13T09:18:00Z"),
} as const;

export const PREVIEW_HISTORY = [
  {
    number: "SH-PREVIEW-0038",
    route: "Njiro → Sekei",
    date: new Date("2026-12-11T09:30:00Z"),
    feeCents: 950000,
  },
  {
    number: "SH-PREVIEW-0031",
    route: "Arusha CBD → Unga Ltd",
    date: new Date("2026-12-09T14:05:00Z"),
    feeCents: 1400000,
  },
  {
    number: "SH-PREVIEW-0027",
    route: "Sakina → Kijenge",
    date: new Date("2026-12-08T11:40:00Z"),
    feeCents: 800000,
  },
] as const;

export const PREVIEW_EARNINGS_BASE_CENTS = 3_150_000;

/** Plain OpenStreetMap links: a preview must not pretend to compute a turn-by-turn route. */
export function previewDirectionsHref(point: { latitude: number; longitude: number }): string {
  return `https://www.openstreetmap.org/?mlat=${point.latitude}&mlon=${point.longitude}#map=17/${point.latitude}/${point.longitude}`;
}

/** The six-digit code the demo courier verifies. Never used outside this page. */
export const PREVIEW_OTP = "481516";
