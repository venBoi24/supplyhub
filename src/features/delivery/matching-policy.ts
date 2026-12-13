/**
 * Shared numbers and pure ordering rules for independent-driver matching. Kept free
 * of server imports so the courier dashboard can render the same 20-second window
 * the server enforces, and so the ranking can be unit-tested without a database.
 */

/** How long one driver holds an offer before the server takes it back. */
export const OFFER_TTL_MS = 20_000;

/** How often an open dashboard asks the server to advance matching. */
export const MATCHING_POLL_MS = 4_000;
export const MATCHING_HEARTBEAT_MS = 5_000;

/** Assumed city speed for turn-by-turn-free ETA ranking. */
export const AVERAGE_CITY_SPEED_KMH = 20;

/** A position older than this no longer ranks a driver as "nearby". */
export const LOCATION_FRESH_MS = 30 * 60_000;

/**
 * Search rings, in kilometres. Matching only reaches past a ring once every
 * remaining candidate inside it has been offered and passed; `null` means
 * "no radius left to respect".
 */
export const RADIUS_LADDER_KM: readonly (number | null)[] = [3, 5, 8, 13, 21, 34, null];

export interface MatchCandidate {
  id: string;
  /** Road-free great-circle distance from the driver to the pickup, when known. */
  distanceKm: number | null;
}

export interface MatchPick {
  candidateId: string;
  /** The smallest ring that contains the chosen driver, or null when location is unknown. */
  ringKm: number | null;
}

/**
 * Pick the driver to offer next. Drivers with a fresh position are ordered by
 * distance and only the nearest ring holding someone may be tapped; drivers
 * without a usable position trail every located one, so a coverage-only fallback
 * can never outrank a driver the platform can actually estimate an arrival for.
 */
export function pickBestCandidate(candidates: readonly MatchCandidate[]): MatchPick | null {
  if (candidates.length === 0) return null;

  const located = candidates
    .filter(
      (candidate): candidate is MatchCandidate & { distanceKm: number } =>
        candidate.distanceKm !== null,
    )
    .sort((a, b) => a.distanceKm - b.distanceKm);

  for (const ring of RADIUS_LADDER_KM) {
    if (ring === null) {
      const fallback = located[0] ?? candidates[0];
      return fallback ? { candidateId: fallback.id, ringKm: null } : null;
    }
    const withinRing = located.find((candidate) => candidate.distanceKm <= ring);
    if (withinRing) return { candidateId: withinRing.id, ringKm: ring };
  }

  return null;
}

/** Great-circle distance in kilometres. */
export function haversineKm(
  from: { latitude: number; longitude: number },
  to: { latitude: number; longitude: number },
): number {
  const earthRadiusKm = 6371;
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = toRadians(to.latitude - from.latitude);
  const dLng = toRadians(to.longitude - from.longitude);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(from.latitude)) * Math.cos(toRadians(to.latitude)) * Math.sin(dLng / 2) ** 2;
  return earthRadiusKm * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function etaMinutes(distanceKm: number): number {
  return (distanceKm / AVERAGE_CITY_SPEED_KMH) * 60;
}

export function isLocationFresh(lastLocationAt: Date | null, now: Date): boolean {
  if (!lastLocationAt) return false;
  return now.getTime() - lastLocationAt.getTime() <= LOCATION_FRESH_MS;
}
