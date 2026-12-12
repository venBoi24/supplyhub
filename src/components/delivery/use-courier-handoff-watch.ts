"use client";

import { useEffect, useRef, useState } from "react";

import {
  decideCourierWatchTick,
  type CourierWatchObservation,
} from "@/features/delivery/handoff-watch";
import { retrySeconds } from "@/features/vendors/capture-watch";
import type { WatchPhase } from "@/features/vendors/capture-watch";

/**
 * Polls one slot's handoff state for the desktop panel.
 *
 * The phone writes the capture; this loop only decides when to look again and what the courier is
 * told meanwhile — the scheduling lives in the pure `decideCourierWatchTick`. The reply is read
 * defensively because a half-downloaded body must never be handed to the panel as a document.
 */
export function useCourierHandoffWatch({
  slot,
  enabled,
  resumeKey,
  onCaptured,
}: {
  slot: string;
  enabled: boolean;
  /** Bumped when a fresh code is minted, which restarts the waiting window. */
  resumeKey: number;
  onCaptured: () => void;
}): { observation: CourierWatchObservation | null; phase: WatchPhase; retryIn: number } {
  const [observation, setObservation] = useState<CourierWatchObservation | null>(null);
  const [phase, setPhase] = useState<WatchPhase>("idle");
  const [retryIn, setRetryIn] = useState(0);
  const captured = useRef(onCaptured);

  useEffect(() => {
    captured.current = onCaptured;
  }, [onCaptured]);

  useEffect(() => {
    if (!enabled) return;

    let disposed = false;
    let timer: number | null = null;
    let inFlight: AbortController | null = null;
    let attempts = 0;
    const startedAt = Date.now();

    const tick = async () => {
      if (disposed) return;
      if (timer !== null) {
        window.clearTimeout(timer);
        timer = null;
      }
      inFlight?.abort();
      inFlight = new AbortController();

      let outcome: CourierWatchObservation | null = null;
      try {
        const response = await fetch(
          `/api/courier/onboarding/verification/status?slot=${encodeURIComponent(slot)}`,
          { method: "GET", credentials: "same-origin", cache: "no-store", signal: inFlight.signal },
        );
        outcome = response.ok ? asObservation(await response.json()) : null;
      } catch {
        outcome = null;
      }

      if (disposed) return;

      const decision = decideCourierWatchTick({
        attempts,
        visible: document.visibilityState === "visible",
        elapsedMs: Date.now() - startedAt,
        outcome,
      });
      attempts = decision.attempts;

      if (outcome) setObservation(outcome);

      if (decision.phase === "received") {
        setPhase("received");
        setRetryIn(0);
        captured.current();
        return;
      }

      setPhase(decision.phase);
      setRetryIn(retrySeconds(decision.nextDelayMs));

      if (decision.nextDelayMs === null) return;
      timer = window.setTimeout(() => void tick(), decision.nextDelayMs);
    };

    const wake = () => {
      if (disposed) return;
      if (document.visibilityState === "hidden") return;
      void tick();
    };

    void tick();
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", wake);

    return () => {
      disposed = true;
      if (timer !== null) window.clearTimeout(timer);
      inFlight?.abort();
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [enabled, resumeKey, slot]);

  return { observation, phase, retryIn };
}

function asObservation(value: unknown): CourierWatchObservation | null {
  if (typeof value !== "object" || value === null) return null;
  const body = value as Record<string, unknown>;
  if (body.ok !== true) return null;

  return {
    redeemed: body.redeemed === true,
    started: body.started === true,
    cancelled: body.cancelled === true,
    expired: body.expired === true,
    frozen: body.frozen === true,
    captured: body.captured !== null && typeof body.captured === "object",
  };
}
