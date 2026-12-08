// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  WATCH_FIRST_DELAY_MS,
  WATCH_GIVE_UP_AFTER_MS,
  WATCH_MAX_DELAY_MS,
  backoffDelay,
  decideWatchTick,
  retrySeconds,
  type WatchObservation,
} from "@/features/vendors/capture-watch";

const pending: WatchObservation = { selfie: null, phoneOpened: false, frozen: false };
const opened: WatchObservation = { selfie: null, phoneOpened: true, frozen: false };
const captured: WatchObservation = {
  selfie: {
    id: "doc_1",
    type: "SELFIE",
    contentType: "image/jpeg",
    byteSize: 204_800,
    createdAt: "2026-12-08T10:00:00.000Z",
  },
  phoneOpened: true,
  frozen: false,
};

function tick(overrides: Partial<Parameters<typeof decideWatchTick>[0]> = {}) {
  return decideWatchTick({
    attempts: 0,
    online: true,
    visible: true,
    elapsedMs: 10_000,
    outcome: pending,
    ...overrides,
  });
}

describe("capture watch schedule", () => {
  it("starts promptly and stays inside a human wait", () => {
    expect(WATCH_FIRST_DELAY_MS).toBeLessThanOrEqual(3_000);
    expect(WATCH_MAX_DELAY_MS).toBeLessThanOrEqual(30_000);
    expect(tick()).toEqual({ phase: "waiting", nextDelayMs: WATCH_FIRST_DELAY_MS, attempts: 0 });
  });

  it("backs off as failures pile up, then holds at the ceiling", () => {
    expect([0, 1, 2, 3, 4, 5, 9].map(backoffDelay)).toEqual([
      2_500, 5_000, 10_000, 20_000, 30_000, 30_000, 30_000,
    ]);
  });

  it("keeps trying on a dead network instead of spinning on it", () => {
    const first = tick({ outcome: null, online: false });
    expect(first.phase).toBe("slow");
    expect(first.attempts).toBe(1);
    // Still scheduled, and already waiting longer than a healthy tick: a connection that comes back
    // has to be noticed without a reload, and a dead one must not be knocked on every two seconds.
    expect(first.nextDelayMs).toBe(backoffDelay(1));

    const later = tick({ outcome: null, online: false, attempts: 4 });
    expect(later.phase).toBe("slow");
    expect(later.nextDelayMs).toBe(WATCH_MAX_DELAY_MS);
    expect(later.attempts).toBe(5);
  });

  it("returns to the fast cadence as soon as the server answers again", () => {
    expect(tick({ outcome: opened, attempts: 4 })).toEqual({
      phase: "waiting",
      nextDelayMs: WATCH_FIRST_DELAY_MS,
      attempts: 0,
    });
  });

  it("stops the moment the selfie is on file, ahead of every other signal", () => {
    // A phone that finished while the laptop was asleep or the code had run out is still a result.
    expect(tick({ outcome: captured, visible: false })).toEqual({
      phase: "received",
      nextDelayMs: null,
      attempts: 0,
    });
    expect(tick({ outcome: captured, elapsedMs: WATCH_GIVE_UP_AFTER_MS + 1 }).phase).toBe(
      "received",
    );
  });

  it("stops when the pack has left the seller's hands", () => {
    expect(tick({ outcome: { ...pending, frozen: true } })).toEqual({
      phase: "frozen",
      nextDelayMs: null,
      attempts: 0,
    });
  });

  it("parks a hidden tab without scheduling a timer", () => {
    expect(tick({ visible: false, attempts: 2 })).toEqual({
      phase: "paused",
      nextDelayMs: null,
      attempts: 2,
    });
  });

  it("gives up when the handoff code itself has expired", () => {
    expect(tick({ elapsedMs: WATCH_GIVE_UP_AFTER_MS }).phase).toBe("expired");
    expect(tick({ elapsedMs: WATCH_GIVE_UP_AFTER_MS, online: false }).phase).toBe("expired");
  });

  it("shows a retry count that never reads as an already-elapsed zero", () => {
    expect(retrySeconds(null)).toBe(0);
    expect(retrySeconds(400)).toBe(1);
    expect(retrySeconds(WATCH_FIRST_DELAY_MS)).toBe(3);
    expect(retrySeconds(WATCH_MAX_DELAY_MS)).toBe(30);
  });
});
