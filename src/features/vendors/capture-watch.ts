/**
 * How a desktop finds out that the phone finished the selfie.
 *
 * The phone is the only device that can take the face capture, and it writes the result straight to
 * the seller's own `vendor_documents` row. The desktop therefore has one job: notice that row. This
 * module is that decision, kept free of React, `fetch` and the clock it is measured against, so the
 * awkward parts — backing off on a dead network, parking while the tab is hidden, giving up when the
 * code has expired — are provable instead of merely plausible.
 *
 * Nothing here is authoritative about the capture. The server's own rows decide; this only schedules
 * the next look and chooses the words the seller is shown while they wait.
 */

/** The first check lands shortly after a phone could plausibly have walked back from a desk. */
export const WATCH_FIRST_DELAY_MS = 2_500;
/** A poll loop must never become a drumbeat on a metered connection. */
export const WATCH_MAX_DELAY_MS = 30_000;
/** The handoff code itself dies at ten minutes, and so does the reason to keep looking. */
export const WATCH_GIVE_UP_AFTER_MS = 10 * 60_000;

export type WatchPhase = "idle" | "waiting" | "slow" | "paused" | "received" | "frozen" | "expired";

/** The selfie row exactly as the status route reports it, or `null` when it is not there yet. */
export interface ReceivedCapture {
  id: string;
  type: string;
  contentType: string;
  byteSize: number;
  createdAt: string;
}

export interface WatchObservation {
  /** The selfie on file, newest wins. `null` means the phone has not finished yet. */
  selfie: ReceivedCapture | null;
  /** A handoff code from this session was opened on the phone. */
  phoneOpened: boolean;
  /** The pack left the seller's hands — submitted or frozen for review — so waiting is over. */
  frozen: boolean;
}

export interface WatchTickInput {
  /** Consecutive unanswered checks, counted since the last answer the server gave. */
  attempts: number;
  online: boolean;
  visible: boolean;
  /** Time since this watch started, in milliseconds. */
  elapsedMs: number;
  /** The status answer, or `null` when the request produced none (offline, timeout, 5xx). */
  outcome: WatchObservation | null;
}

export interface WatchDecision {
  phase: WatchPhase;
  /** Milliseconds until the next check. `null` means this watch is finished. */
  nextDelayMs: number | null;
  /** The attempt counter the next tick must carry. */
  attempts: number;
}

/**
 * 2.5s → 5s → 10s → 20s → 30s, then flat. Growing gaps are what keep a seller on mobile data or a
 * flapping tunnel from turning a wait into a stall: the loop keeps trying, and backs off as it fails.
 */
export function backoffDelay(attempts: number): number {
  if (attempts <= 0) return WATCH_FIRST_DELAY_MS;
  return Math.min(WATCH_FIRST_DELAY_MS * 2 ** Math.min(attempts, 10), WATCH_MAX_DELAY_MS);
}

export function decideWatchTick(input: WatchTickInput): WatchDecision {
  // The capture is the whole point of the wait, so it outranks every other signal — including a
  // hidden tab, which is how a phone that finished while the laptop slept is still greeted with the
  // result the moment the lid opens.
  if (input.outcome?.selfie) {
    return { phase: "received", nextDelayMs: null, attempts: 0 };
  }

  if (input.outcome?.frozen) {
    return { phase: "frozen", nextDelayMs: null, attempts: 0 };
  }

  if (input.elapsedMs >= WATCH_GIVE_UP_AFTER_MS) {
    return { phase: "expired", nextDelayMs: null, attempts: 0 };
  }

  if (!input.visible) {
    // The `visibilitychange` listener restarts the loop; a hidden tab holding a timer would burn
    // battery and data for a screen nobody is looking at.
    return { phase: "paused", nextDelayMs: null, attempts: input.attempts };
  }

  if (!input.outcome) {
    // Counted before scheduled, so the very first miss already waits longer than a healthy tick:
    // gaps of 5s, 10s, 20s, then 30s, instead of asking a dead network twice in two seconds.
    const attempts = input.attempts + 1;
    return { phase: "slow", nextDelayMs: backoffDelay(attempts), attempts };
  }

  // The server answered, so whatever the last few gaps were, the watch is healthy again and says so.
  return { phase: "waiting", nextDelayMs: backoffDelay(0), attempts: 0 };
}

/** Rounded, human-facing seconds for "checking again in Ns", never a countdown that says 0s. */
export function retrySeconds(nextDelayMs: number | null): number {
  if (nextDelayMs === null) return 0;
  return Math.max(1, Math.round(nextDelayMs / 1000));
}
