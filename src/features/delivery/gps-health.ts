/**
 * Whether the courier's position on the map can be trusted right now.
 *
 * Every input is observed, never assumed: the browser's own geolocation state, the accuracy radius the
 * device reported with the fix, and the timestamp the server holds for the courier's last published
 * position. A courier is never shown "live" because a map tile painted.
 */

export type GpsFixState = "idle" | "locating" | "sharing" | "denied" | "unsupported";

export type GpsHealthKey =
  "connected" | "weak" | "stale" | "locating" | "denied" | "unsupported" | "off";

export type GpsTone = "success" | "warning" | "danger" | "neutral";

/** The publisher posts at most one fix every 20 seconds, so a minute without one means the tab stopped. */
export const GPS_STALE_AFTER_MS = 60_000;

/** A phone indoors routinely reports 60–150 m. Past this radius the pin is an approximation. */
export const GPS_WEAK_ACCURACY_METERS = 50;

const TONES: Record<GpsHealthKey, GpsTone> = {
  connected: "success",
  weak: "warning",
  stale: "warning",
  locating: "neutral",
  denied: "danger",
  unsupported: "neutral",
  off: "neutral",
};

export interface GpsHealthInput {
  /** The device's geolocation state for this page. */
  state: GpsFixState;
  /** Radius in metres from the newest fix the device produced, when it reported one. */
  accuracyMeters: number | null;
  /** Newest of the client fix time and the position the server has stored, in epoch milliseconds. */
  lastSeenAt: number | null;
  now: number;
}

export interface GpsHealth {
  key: GpsHealthKey;
  tone: GpsTone;
  /** Metres since the last fix, when both a fix and a clock reading exist. */
  ageMs: number | null;
}

export function decideGpsHealth({
  state,
  accuracyMeters,
  lastSeenAt,
  now,
}: GpsHealthInput): GpsHealth {
  const ageMs = lastSeenAt == null ? null : Math.max(0, now - lastSeenAt);
  const stale = ageMs != null && ageMs > GPS_STALE_AFTER_MS;

  let key: GpsHealthKey;
  if (state === "unsupported") key = "unsupported";
  else if (state === "denied") key = "denied";
  else if (state === "idle") key = "off";
  else if (state === "locating") key = stale ? "stale" : "locating";
  else if (accuracyMeters != null && accuracyMeters > GPS_WEAK_ACCURACY_METERS) key = "weak";
  else key = stale ? "stale" : "connected";

  return { key, tone: TONES[key], ageMs };
}
