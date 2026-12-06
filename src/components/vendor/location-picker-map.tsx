"use client";

import "leaflet/dist/leaflet.css";

import { useEffect, useRef, useState } from "react";
import type { LeafletMouseEvent, Map as LeafletMap, Marker as LeafletMarker } from "leaflet";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export interface LocationPickerValue {
  latitude: number | null;
  longitude: number | null;
  address: string;
}

export function LocationPickerMap({
  value,
  onChange,
}: {
  value: LocationPickerValue;
  onChange: (value: LocationPickerValue) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const markerRef = useRef<LeafletMarker | null>(null);
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);

  async function reverseGeocode(lat: number, lng: number, cb: (addr: string) => void) {
    try {
      const res = await fetch(
        "https://nominatim.openstreetmap.org/reverse?format=json&lat=" + lat + "&lon=" + lng,
      );
      const data = await res.json();
      cb(data?.display_name ?? lat.toFixed(5) + ", " + lng.toFixed(5));
    } catch {
      cb(lat.toFixed(5) + ", " + lng.toFixed(5));
    }
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const L = await import("leaflet");
      if (cancelled || !containerRef.current) return;
      const map = L.map(containerRef.current, { zoomControl: true });
      mapRef.current = map;
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(map);

      const initialLat = value.latitude ?? -6.7924;
      const initialLng = value.longitude ?? 39.2083;
      map.setView([initialLat, initialLng], 13);

      const marker = L.marker([initialLat, initialLng], {
        draggable: true,
        icon: L.divIcon({
          className: "bg-accent rounded-full border-2 border-white shadow",
          iconSize: [16, 16],
          iconAnchor: [8, 8],
        }),
      }).addTo(map);
      markerRef.current = marker;

      marker.on("dragend", () => {
        const pos = marker.getLatLng();
        onChange({ latitude: pos.lat, longitude: pos.lng, address: value.address });
        reverseGeocode(pos.lat, pos.lng, (addr) => {
          onChange({ latitude: pos.lat, longitude: pos.lng, address: addr });
        });
      });

      map.on("click", (event) => {
        const { lat, lng } = (event as LeafletMouseEvent).latlng;
        marker.setLatLng([lat, lng]);
        onChange({ latitude: lat, longitude: lng, address: value.address });
        reverseGeocode(lat, lng, (addr) => {
          onChange({ latitude: lat, longitude: lng, address: addr });
        });
      });
    })();

    return () => {
      cancelled = true;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
    // Mount once: the map and marker are created here and owned by Leaflet afterwards.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function searchLocation() {
    if (!query.trim()) return;
    setSearching(true);
    try {
      const res = await fetch(
        "https://nominatim.openstreetmap.org/search?format=json&q=" +
          encodeURIComponent(query) +
          "&limit=1",
      );
      const data = await res.json();
      if (data?.[0]) {
        const lat = parseFloat(data[0].lat);
        const lng = parseFloat(data[0].lon);
        if (mapRef.current && markerRef.current) {
          mapRef.current.setView([lat, lng], 15);
          markerRef.current.setLatLng([lat, lng]);
        }
        onChange({ latitude: lat, longitude: lng, address: data[0].display_name ?? query });
      }
    } finally {
      setSearching(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search for a location"
        />
        <Button type="button" onClick={searchLocation} disabled={searching}>
          {searching ? "..." : "Search"}
        </Button>
      </div>
      <div
        ref={containerRef}
        className="h-64 w-full rounded-xl border border-border bg-surface-muted"
      />
      <p className="text-xs text-muted-foreground">
        {value.latitude != null && value.longitude != null
          ? value.latitude.toFixed(5) +
            ", " +
            value.longitude.toFixed(5) +
            (value.address ? " - " + value.address : "")
          : "Click or drag the marker to set your shop location."}
      </p>
    </div>
  );
}
