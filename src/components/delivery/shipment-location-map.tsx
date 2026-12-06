"use client";

import "leaflet/dist/leaflet.css";

import { useEffect, useRef, useState } from "react";
import type * as Leaflet from "leaflet";

import type { ShipmentMapPointId } from "@/features/delivery/shipment-location";
import { useI18n } from "@/i18n/client";

export interface ShipmentMapMarker {
  id: ShipmentMapPointId;
  latitude: number;
  longitude: number;
  /** ISO timestamp for the courier marker only, so the legend can date the sighting. */
  observedAt?: string | null;
}

interface ShipmentLocationMapProps {
  markers: ShipmentMapMarker[];
  ariaLabel: string;
  className?: string;
}

// Free OpenStreetMap raster tiles — the same keyless basemap the studio location picker and the
// courier console already ship with. Nothing here estimates a route or animates a vehicle: the
// only points drawn are the ones stored on the shipment, and a missing coordinate means no marker.
const TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const TILE_ATTR =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

const MARKER_HTML: Record<ShipmentMapPointId, string> = {
  pickup:
    '<span class="slm-pin slm-pin--pickup"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6"/></svg></span>',
  dropoff:
    '<span class="slm-pin slm-pin--dropoff"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5M5 9.5V21h14V9.5M9.5 21v-6h5v6"/></svg></span>',
  courier:
    '<span class="slm-pin slm-pin--courier"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 16V7h11v9M14 10h4l3 3v3h-7M6.5 20a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6ZM17.5 20a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6Z"/></svg></span>',
};

const POINT_LABEL_KEYS: Record<ShipmentMapPointId, string> = {
  pickup: "delivery.common.pickup",
  dropoff: "delivery.common.dropoff",
  courier: "delivery.buyer.mapCourierPoint",
};

function markerKey(markers: ShipmentMapMarker[]): string {
  return markers.map((m) => `${m.id}:${m.latitude},${m.longitude}:${m.observedAt ?? ""}`).join("|");
}

export function ShipmentLocationMap({ markers, ariaLabel, className }: ShipmentLocationMapProps) {
  const { t, formatDate } = useI18n();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<Leaflet.Map | null>(null);
  const layerRef = useRef<Leaflet.LayerGroup | null>(null);
  const [ready, setReady] = useState(false);
  const [tilesOk, setTilesOk] = useState(true);

  // Build the basemap once; Leaflet owns the DOM inside the container from then on.
  useEffect(() => {
    let cancelled = false;
    let map: Leaflet.Map | null = null;
    let observer: ResizeObserver | null = null;

    void (async () => {
      const L = await import("leaflet");
      if (cancelled || !containerRef.current) return;

      map = L.map(containerRef.current, {
        center: [-6.7924, 39.2083],
        zoom: 11,
        zoomControl: true,
        attributionControl: true,
        scrollWheelZoom: false,
        keyboard: false,
      });
      mapRef.current = map;
      layerRef.current = L.layerGroup().addTo(map);

      const tiles = L.tileLayer(TILE_URL, { attribution: TILE_ATTR, maxZoom: 19 });
      let errors = 0;
      tiles.on("tileerror", () => {
        errors += 1;
        if (errors > 4 && !cancelled) setTilesOk(false);
      });
      tiles.on("tileload", () => {
        if (!cancelled) setTilesOk(true);
      });
      tiles.addTo(map);

      setReady(true);

      // The card is fluid: the sidebar breakpoint, the mobile stack and tab switches all
      // resize the container, and Leaflet needs to be told when that happens.
      if (typeof ResizeObserver !== "undefined" && containerRef.current) {
        observer = new ResizeObserver(() => mapRef.current?.invalidateSize({ animate: false }));
        observer.observe(containerRef.current);
      }
    })();

    return () => {
      cancelled = true;
      observer?.disconnect();
      if (map) map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  // Draw the stored coordinates and frame them.
  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!ready || !map || !layer) return;
    let cancelled = false;

    void (async () => {
      const L = await import("leaflet");
      if (cancelled) return;

      layer.clearLayers();
      const points: [number, number][] = [];

      for (const marker of markers) {
        points.push([marker.latitude, marker.longitude]);
        L.marker([marker.latitude, marker.longitude], {
          icon: L.divIcon({
            className: "slm-icon",
            html: MARKER_HTML[marker.id],
            iconSize: [26, 26],
            iconAnchor: [13, 13],
          }),
          interactive: false,
          keyboard: false,
          title: t(POINT_LABEL_KEYS[marker.id]),
        }).addTo(layer);
      }

      if (points.length > 1) {
        map.fitBounds(L.latLngBounds(points), { padding: [34, 34], maxZoom: 15 });
      } else if (points.length === 1 && points[0]) {
        map.setView(points[0], 15);
      }
    })();

    return () => {
      cancelled = true;
    };
    // `markerKey` keeps this effect quiet across re-renders that reuse the same coordinates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, markerKey(markers), t]);

  return (
    <div className={className}>
      <div className="relative overflow-hidden rounded-xl border border-border bg-surface-muted">
        <div
          ref={containerRef}
          role="img"
          aria-label={ariaLabel}
          className="slm-map h-64 w-full sm:h-72"
        />
        {!tilesOk ? (
          <p className="pointer-events-none absolute inset-x-0 bottom-8 z-[500] mx-auto w-fit rounded-lg border border-border bg-surface px-3 py-1.5 text-center text-xs text-muted-foreground shadow-sm">
            {t("delivery.buyer.mapUnavailable")}
          </p>
        ) : null}
      </div>

      {markers.length > 0 ? (
        <ul className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
          {markers.map((marker) => (
            <li key={marker.id} className="inline-flex items-center gap-2">
              <span aria-hidden="true" className={`slm-legend slm-legend--${marker.id}`} />
              <span>
                {t(POINT_LABEL_KEYS[marker.id])}
                {marker.id === "courier" && marker.observedAt
                  ? ` · ${formatDate(marker.observedAt)}`
                  : ""}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      <style jsx global>{`
        .slm-map {
          background: var(--surface-muted);
          font-family: inherit;
        }
        .slm-map .leaflet-control-attribution {
          background: color-mix(in srgb, var(--surface) 82%, transparent);
          color: var(--muted-foreground);
          font-size: 10px;
          backdrop-filter: blur(4px);
        }
        .slm-map .leaflet-control-attribution a {
          color: var(--accent);
        }
        .slm-map .leaflet-bar {
          border: 1px solid var(--border);
          box-shadow: 0 4px 14px rgba(11, 16, 32, 0.08);
        }
        .slm-map .leaflet-bar a {
          background: var(--surface);
          color: var(--foreground);
          border-bottom: 1px solid var(--border);
        }
        .slm-map .leaflet-bar a:hover {
          background: var(--surface-muted);
          color: var(--accent);
        }
        .slm-map .leaflet-bar a.leaflet-disabled {
          background: var(--surface-muted);
          color: var(--muted-foreground);
        }
        .slm-icon {
          background: transparent;
          border: none;
        }
        .slm-pin {
          display: grid;
          place-items: center;
          width: 26px;
          height: 26px;
          border-radius: 9999px;
          border: 2px solid var(--surface);
          box-shadow: 0 2px 8px rgba(11, 16, 32, 0.28);
        }
        .slm-pin--pickup {
          background: var(--mint);
          color: #f0fdfa;
        }
        .slm-pin--dropoff {
          background: var(--accent);
          color: var(--accent-foreground);
        }
        .slm-pin--courier {
          background: var(--primary);
          color: var(--primary-foreground);
          box-shadow:
            0 0 0 4px color-mix(in srgb, var(--primary) 18%, transparent),
            0 2px 8px rgba(11, 16, 32, 0.28);
        }
        .slm-legend {
          display: inline-block;
          width: 10px;
          height: 10px;
          border-radius: 9999px;
          border: 1.5px solid var(--surface);
          box-shadow: 0 0 0 1px var(--border-strong);
        }
        .slm-legend--pickup {
          background: var(--mint);
        }
        .slm-legend--dropoff {
          background: var(--accent);
        }
        .slm-legend--courier {
          background: var(--primary);
        }
      `}</style>
    </div>
  );
}
