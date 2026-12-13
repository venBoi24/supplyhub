"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** How often the buyer's tracking page re-renders while a delivery is active. */
const TRACKING_REFRESH_MS = 60_000;

/**
 * Keeps an open tracking page current without the buyer pressing anything. It only
 * re-runs the server render; no location or order data crosses the interval, and
 * nothing polls once the shipment is terminal.
 */
export function TrackingAutoRefresh({ active }: { active: boolean }) {
  const router = useRouter();

  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      router.refresh();
    }, TRACKING_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [active, router]);

  return null;
}
