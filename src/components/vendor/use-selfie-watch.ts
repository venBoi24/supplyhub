"use client";

import { useEffect, useRef, useState } from "react";

import {
  decideWatchTick,
  retrySeconds,
  type ReceivedCapture,
  type WatchObservation,
  type WatchPhase,
} from "@/features/vendors/capture-watch";

/** Lean by design: this is asked far more often than a page is rendered. */
export const VERIFICATION_WATCH_ENDPOINT = "/api/vendor/onboarding/verification/status";

export interface SelfieWatchState {
  phase: WatchPhase;
  /** Whole seconds until the next check, for the "checking again in Ns" line. */
  retryIn: number;
  /** The handoff code was opened on the phone, so the seller knows the link was good. */
  phoneOpened: boolean;
}

const IDLE: SelfieWatchState = { phase: "idle", retryIn: 0, phoneOpened: false };

/**
 * Reads our own status reply without trusting it.
 *
 * The shape is the server's business, but a half-downloaded JSON body — the exact thing that happens
 * on the network this hook exists for — arrives as whatever it managed to parse, and a `selfie` of
 * `true` would otherwise be handed to the wizard as a document.
 */
function asObservation(value: unknown): WatchObservation | null {
  if (typeof value !== "object" || value === null) return null;
  const body = value as Record<string, unknown>;
  if (body.ok !== true) return null;

  const selfie = body.selfie;
  if (selfie !== null) {
    if (typeof selfie !== "object" || selfie === null) return null;
    const row = selfie as Record<string, unknown>;
    if (
      typeof row.id !== "string" ||
      typeof row.type !== "string" ||
      typeof row.contentType !== "string" ||
      typeof row.byteSize !== "number" ||
      typeof row.createdAt !== "string"
    ) {
      return null;
    }
  }

  return {
    selfie: (selfie ?? null) as ReceivedCapture | null,
    phoneOpened: body.phoneOpened === true,
    frozen: body.frozen === true,
  };
}

/**
 * Watches the server for the phone's selfie and stops the moment it lands.
 *
 * The capture is written by the phone and read from the database, so this loop owns no state about
 * what has been taken — it only decides when to look again and what the seller is told meanwhile. The
 * scheduling itself lives in `decideWatchTick`, which is where the back-off, the parked tab and the
 * ten-minute horizon are actually specified.
 *
 * A request that never lands is normal here, not an error: a laptop on a hotel network, a phone
 * still uploading, a tunnel that blinked. Each failure only lengthens the next gap. The loop is
 * aborted on unmount and when the code is re-issued, so a seller who closes the panel is not left
 * polling a page that no longer shows it.
 */
export function useSelfieWatch({
  enabled,
  resumeKey,
  onCaptured,
}: {
  enabled: boolean;
  /** Bumped when a fresh handoff code is issued, which restarts the waiting window. */
  resumeKey: number;
  onCaptured: (capture: ReceivedCapture) => void;
}): SelfieWatchState {
  const [state, setState] = useState<SelfieWatchState>(IDLE);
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

      let outcome: WatchObservation | null = null;
      try {
        const response = await fetch(VERIFICATION_WATCH_ENDPOINT, {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          signal: inFlight.signal,
        });
        outcome = response.ok ? asObservation(await response.json()) : null;
      } catch {
        outcome = null;
      }

      if (disposed) return;

      const decision = decideWatchTick({
        attempts,
        online: navigator.onLine,
        visible: document.visibilityState === "visible",
        elapsedMs: Date.now() - startedAt,
        outcome,
      });
      attempts = decision.attempts;

      if (decision.phase === "received" && outcome?.selfie) {
        // Hand the row to the page and let it navigate; a terminal phase schedules nothing, because
        // from here the render itself is the source of truth.
        setState({ phase: "received", retryIn: 0, phoneOpened: true });
        captured.current(outcome.selfie);
        return;
      }

      setState({
        phase: decision.phase,
        retryIn: retrySeconds(decision.nextDelayMs),
        phoneOpened: outcome?.phoneOpened ?? false,
      });

      if (decision.nextDelayMs === null) return;
      timer = window.setTimeout(() => void tick(), decision.nextDelayMs);
    };

    // A tab that wakes up, or a connection that comes back, should look immediately rather than sit
    // out the rest of a back-off gap nobody was watching.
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
  }, [enabled, resumeKey]);

  // A watch that is switched off *reads* as idle without needing a render of its own. The last state
  // it held is still in the hook — which is what lets the "photo received" line survive the moment
  // the panel stops polling — but a seller who deletes the capture, or who is on a device that can
  // use its own camera, must never see a stale "waiting" under it.
  return enabled ? state : IDLE;
}
