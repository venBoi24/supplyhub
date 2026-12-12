"use client";

import { useEffect, useState } from "react";

import {
  CAPTURE_SURFACE_MEDIA_QUERIES,
  decideCaptureSurface,
  readCaptureSurfaceSignals,
  type CaptureSurface,
} from "@/features/delivery/capture-surface";

/**
 * The page's surface, measured from hardware capability rather than width.
 *
 * `null` is the honest server and first-paint answer — the browser has not been consulted yet — and
 * the cards render their stored state until it flips. The listener re-reads the signals when a
 * keyboard is detached or the media state otherwise changes mid-session.
 */
export function useCaptureSurface(): CaptureSurface | null {
  const [surface, setSurface] = useState<CaptureSurface | null>(null);

  useEffect(() => {
    const read = () => setSurface(decideCaptureSurface(readCaptureSurfaceSignals()));
    read();

    const queries = [
      window.matchMedia(CAPTURE_SURFACE_MEDIA_QUERIES.coarsePointer),
      window.matchMedia(CAPTURE_SURFACE_MEDIA_QUERIES.hover),
    ];
    queries.forEach((query) => query.addEventListener("change", read));
    return () => queries.forEach((query) => query.removeEventListener("change", read));
  }, []);

  return surface;
}
