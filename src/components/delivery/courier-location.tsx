"use client";

import { useEffect, useRef, useState } from "react";
import { LocateFixed } from "lucide-react";

import { decideGpsHealth, type GpsHealthKey } from "@/features/delivery/gps-health";
import { useT } from "@/i18n/client";
import { cn } from "@/lib/utils/cn";

interface Fix {
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  /** When this device produced the fix, in epoch milliseconds. */
  at: number;
}

type SharingState = "idle" | "locating" | "sharing" | "denied" | "unsupported";

function toFix(position: GeolocationPosition): Fix {
  const accuracy = position.coords.accuracy;
  return {
    latitude: position.coords.latitude,
    longitude: position.coords.longitude,
    accuracyMeters: Number.isFinite(accuracy) ? Math.round(accuracy) : null,
    at: Date.now(),
  };
}

const WATCH_OPTIONS: PositionOptions = {
  enableHighAccuracy: true,
  maximumAge: 15_000,
  timeout: 20_000,
};

function useWatchedFix(enabled: boolean) {
  const [fix, setFix] = useState<Fix | null>(null);
  const [reported, setReported] = useState<SharingState | null>(null);

  useEffect(() => {
    if (!enabled) return;
    if (!("geolocation" in navigator)) return;

    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        setFix(toFix(position));
        setReported("sharing");
      },
      (error) => {
        setReported(error.code === error.PERMISSION_DENIED ? "denied" : "locating");
      },
      WATCH_OPTIONS,
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [enabled]);

  const supported = typeof navigator === "undefined" || "geolocation" in navigator;
  const state: SharingState = !enabled
    ? "idle"
    : !supported
      ? "unsupported"
      : (reported ?? "locating");

  return { fix, state };
}

/**
 * The courier's own position, and an honest statement about how far it can be trusted.
 *
 * One geolocation watch does both jobs: it reports fixes to the shipment — only while a parcel is in the
 * courier's hands, and at most every 20 seconds — and it paints the accuracy radius the device reported
 * beside the position the server already holds. Refused permission, a wide radius and a silent device each
 * get their own line, because "sharing" is not the same as "usable".
 */
export function CourierGpsStatus({
  shipmentId,
  publish,
  observe,
  storedAt,
}: {
  shipmentId: string;
  /** Post fixes to this shipment; the server refuses anything outside its delivery window. */
  publish: boolean;
  /** Watch the device at all. A closed job has nothing to watch for. */
  observe: boolean;
  storedAt: string | null;
}) {
  const t = useT();
  const { fix, state } = useWatchedFix(observe);
  const lastSentAt = useRef(0);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!observe) return;
    const timer = window.setInterval(() => setNow(Date.now()), 5_000);
    return () => window.clearInterval(timer);
  }, [observe]);

  useEffect(() => {
    if (!publish || !fix) return;
    const stamp = Date.now();
    if (stamp - lastSentAt.current < 20_000) return;
    lastSentAt.current = stamp;
    void fetch(`/api/delivery/shipments/${shipmentId}/location`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        latitude: fix.latitude,
        longitude: fix.longitude,
        accuracyMeters: fix.accuracyMeters,
      }),
      keepalive: true,
    }).catch(() => {
      // The next fix retries; there is nothing for the courier to do about a dropped report.
    });
  }, [publish, fix, shipmentId]);

  const stored = storedAt ? Date.parse(storedAt) : null;
  const seen = Math.max(fix?.at ?? -1, stored ?? -1);
  const health = decideGpsHealth({
    state,
    accuracyMeters: fix?.accuracyMeters ?? null,
    lastSeenAt: seen < 0 ? null : seen,
    now,
  });

  return (
    <div className="space-y-1.5">
      <p className="flex items-center gap-2 text-xs font-medium" role="status">
        <span
          aria-hidden="true"
          className={cn(
            "size-2 shrink-0 rounded-full",
            health.tone === "success"
              ? "bg-success"
              : health.tone === "warning"
                ? "bg-warning"
                : health.tone === "danger"
                  ? "bg-danger"
                  : "bg-muted-foreground/60",
          )}
        />
        {gpsLabel(t, health.key)}
      </p>

      <p className="flex items-start gap-2 text-xs leading-5 text-muted-foreground">
        <LocateFixed className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        <span className="min-w-0">{gpsDetail(t, health.key, fix)}</span>
      </p>

      {health.key === "stale" || health.key === "weak" ? (
        <p className="text-xs leading-5 text-warning">{gpsLabel(t, `${health.key}Body`)}</p>
      ) : null}
    </div>
  );
}

function gpsLabel(t: ReturnType<typeof useT>, suffix: string): string {
  return t(`delivery.courierApp.map.gps.${suffix}`);
}

function gpsDetail(t: ReturnType<typeof useT>, key: GpsHealthKey, fix: Fix | null): string {
  if (key === "denied") return gpsLabel(t, "deniedBody");
  if (key === "unsupported") return gpsLabel(t, "unsupportedBody");
  if (key === "off") return gpsLabel(t, "offBody");
  if (!fix) return gpsLabel(t, "waiting");
  return t("delivery.courierApp.map.gps.accuracy", {
    meters: fix.accuracyMeters ?? 0,
    time: new Date(fix.at).toLocaleTimeString(),
  });
}

/**
 * Hidden coordinate fields for a transition form. The fix is whatever the device returns on
 * mount; if none arrives the fields stay empty and the server records the event without
 * coordinates — it never invents a position.
 */
export function LocateFields({ enabled = true }: { enabled?: boolean }) {
  const { fix } = useWatchedFix(enabled);
  return (
    <>
      <input type="hidden" name="latitude" value={fix ? fix.latitude.toFixed(7) : ""} />
      <input type="hidden" name="longitude" value={fix ? fix.longitude.toFixed(7) : ""} />
      <input
        type="hidden"
        name="accuracyMeters"
        value={fix?.accuracyMeters != null ? String(fix.accuracyMeters) : ""}
      />
    </>
  );
}
