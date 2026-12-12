/**
 * How a courier's desktop learns that the phone finished a slot.
 *
 * Same shape as the seller's `capture-watch.ts`, one notch wider: the courier panel distinguishes
 * scanned, capturing, cancelled and expired, so the tick decision consumes the full observation the
 * status route reports. Scheduling (back-off, hidden-tab parking, the ten-minute horizon) is reused
 * from the seller module unchanged — one rule for how often a waiting page is allowed to ask.
 */

import {
  backoffDelay,
  WATCH_GIVE_UP_AFTER_MS,
  type WatchPhase,
} from "@/features/vendors/capture-watch";

export interface CourierWatchObservation {
  redeemed: boolean;
  started: boolean;
  cancelled: boolean;
  expired: boolean;
  frozen: boolean;
  captured: boolean;
}

export interface CourierWatchTickInput {
  attempts: number;
  visible: boolean;
  elapsedMs: number;
  outcome: CourierWatchObservation | null;
}

export interface CourierWatchDecision {
  /** Same vocabulary as the seller watch; the panel renders it through `decideHandoffPanelState`. */
  phase: WatchPhase;
  nextDelayMs: number | null;
  attempts: number;
}

export function decideCourierWatchTick(input: CourierWatchTickInput): CourierWatchDecision {
  if (input.outcome?.captured) return { phase: "received", nextDelayMs: null, attempts: 0 };

  // Cancelled and frozen both end the wait for the same reason: nothing more can arrive on this code.
  if (input.outcome?.cancelled || input.outcome?.frozen) {
    return { phase: "frozen", nextDelayMs: null, attempts: 0 };
  }

  if (input.outcome?.expired) return { phase: "expired", nextDelayMs: null, attempts: 0 };

  if (input.elapsedMs >= WATCH_GIVE_UP_AFTER_MS) {
    return { phase: "expired", nextDelayMs: null, attempts: 0 };
  }

  if (!input.visible) {
    return { phase: "paused", nextDelayMs: null, attempts: input.attempts };
  }

  if (!input.outcome) {
    const attempts = input.attempts + 1;
    return { phase: "slow", nextDelayMs: backoffDelay(attempts), attempts };
  }

  return { phase: "waiting", nextDelayMs: backoffDelay(0), attempts: 0 };
}
