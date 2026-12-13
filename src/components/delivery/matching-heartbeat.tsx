"use client";

import { useEffect } from "react";

import { MATCHING_HEARTBEAT_MS } from "@/features/delivery/matching-policy";

/**
 * An open driver dashboard asks the server to advance matching every few seconds.
 * The server owns the offer clock; this only makes sure a lapsed offer is noticed
 * even when the seller's panel is closed.
 */
export function MatchingHeartbeat() {
  useEffect(() => {
    let stopped = false;
    const beat = () => {
      if (stopped) return;
      void fetch("/api/delivery/matching/tick", { method: "POST", cache: "no-store" }).catch(
        () => undefined,
      );
    };
    beat();
    const timer = window.setInterval(beat, MATCHING_HEARTBEAT_MS);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, []);

  return null;
}
