"use client";

import { useEffect, useRef, useState } from "react";

import { useT } from "@/i18n/client";

interface Fix {
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
}

type SharingState = "idle" | "locating" | "sharing" | "denied" | "unsupported";

function toFix(position: GeolocationPosition): Fix {
  const accuracy = position.coords.accuracy;
  return {
    latitude: position.coords.latitude,
    longitude: position.coords.longitude,
    accuracyMeters: Number.isFinite(accuracy) ? Math.round(accuracy) : null,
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
 * Streams the device's own position to the shipment while the parcel is on the road. The
 * browser decides nothing: it reports fixes at most every 20 seconds and the server refuses
 * anything outside the active delivery window. Nothing renders when sharing is off.
 */
export function CourierLocationPublisher({
  shipmentId,
  active,
}: {
  shipmentId: string;
  active: boolean;
}) {
  const t = useT();
  const { fix, state } = useWatchedFix(active);
  const lastSentAt = useRef(0);

  useEffect(() => {
    if (!active || !fix) return;
    const now = Date.now();
    if (now - lastSentAt.current < 20_000) return;
    lastSentAt.current = now;
    void fetch(`/api/delivery/shipments/${shipmentId}/location`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(fix),
      keepalive: true,
    }).catch(() => {
      // The next fix retries; nothing for the courier to do about a dropped report.
    });
  }, [active, fix, shipmentId]);

  if (!active) return null;

  const label =
    state === "sharing"
      ? t("delivery.live.sharing")
      : state === "denied"
        ? t("delivery.live.denied")
        : state === "unsupported"
          ? t("delivery.live.unsupported")
          : t("delivery.live.locating");

  return (
    <p className="text-xs text-muted-foreground" role="status">
      {label}
    </p>
  );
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
