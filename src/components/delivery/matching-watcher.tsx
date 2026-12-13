"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

import { OfferCountdown } from "@/components/delivery/offer-countdown";
import { MATCHING_POLL_MS } from "@/features/delivery/matching-policy";

/**
 * The seller's view of matching is server-rendered; this poll only nudges the
 * server along and refreshes the panel when the round changed (new driver, new
 * clock, exhaustion). No address or phone data crosses the poll.
 */
export function MatchingWatcher({
  shipmentId,
  signature,
  expiresAt,
}: {
  shipmentId: string;
  signature: string;
  expiresAt: string | null;
}) {
  const router = useRouter();

  useEffect(() => {
    let stopped = false;
    const poll = async () => {
      if (stopped) return;
      try {
        const response = await fetch(`/api/delivery/matching/${shipmentId}`, {
          cache: "no-store",
        });
        if (!response.ok) return;
        const body = (await response.json()) as { ok?: boolean; signature?: string };
        if (body.ok && body.signature && body.signature !== signature) {
          router.refresh();
        }
      } catch {
        // A dropped poll is not an error the seller can act on; the next one retries.
      }
    };
    const timer = window.setInterval(() => void poll(), MATCHING_POLL_MS);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [shipmentId, signature, router]);

  if (!expiresAt) return null;
  return <OfferCountdown expiresAt={expiresAt} />;
}
