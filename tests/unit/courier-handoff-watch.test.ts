// @vitest-environment node

import { describe, expect, it } from "vitest";

import {
  decideCourierWatchTick,
  type CourierWatchObservation,
} from "@/features/delivery/handoff-watch";
import { WATCH_GIVE_UP_AFTER_MS, backoffDelay } from "@/features/vendors/capture-watch";

/**
 * The scheduling rule behind the courier desktop's auto-sync: one pure function decides every tick,
 * so the panel can never invent progress the server has not reported. These pins mirror the seller
 * watch contract because both flows are allowed exactly one question cadence.
 */

function observation(overrides: Partial<CourierWatchObservation> = {}): CourierWatchObservation {
  return {
    redeemed: true,
    started: false,
    cancelled: false,
    expired: false,
    frozen: false,
    captured: false,
    ...overrides,
  };
}

describe("decideCourierWatchTick", () => {
  it("stops on a received capture, outranking even a hidden tab", () => {
    const tick = decideCourierWatchTick({
      attempts: 4,
      visible: false,
      elapsedMs: WATCH_GIVE_UP_AFTER_MS,
      outcome: observation({ captured: true }),
    });
    expect(tick).toEqual({ phase: "received", nextDelayMs: null, attempts: 0 });
  });

  it("ends the wait when the code was cancelled or the documents froze", () => {
    for (const overrides of [{ cancelled: true }, { frozen: true }] as const) {
      const tick = decideCourierWatchTick({
        attempts: 2,
        visible: true,
        elapsedMs: 1000,
        outcome: observation(overrides),
      });
      expect(tick.phase).toBe("frozen");
      expect(tick.nextDelayMs).toBeNull();
    }
  });

  it("ends the wait on a server-reported expiry or the ten-minute horizon", () => {
    const expired = decideCourierWatchTick({
      attempts: 1,
      visible: true,
      elapsedMs: 1000,
      outcome: observation({ expired: true }),
    });
    expect(expired.phase).toBe("expired");

    const horizon = decideCourierWatchTick({
      attempts: 9,
      visible: true,
      elapsedMs: WATCH_GIVE_UP_AFTER_MS,
      outcome: null,
    });
    expect(horizon).toEqual({ phase: "expired", nextDelayMs: null, attempts: 0 });
  });

  it("parks while the tab is hidden and keeps the attempt count for the wake-up", () => {
    const tick = decideCourierWatchTick({
      attempts: 3,
      visible: false,
      elapsedMs: 2000,
      outcome: observation(),
    });
    expect(tick).toEqual({ phase: "paused", nextDelayMs: null, attempts: 3 });
  });

  it("backs off when the status request itself failed", () => {
    const tick = decideCourierWatchTick({
      attempts: 2,
      visible: true,
      elapsedMs: 3000,
      outcome: null,
    });
    expect(tick.phase).toBe("slow");
    expect(tick.attempts).toBe(3);
    expect(tick.nextDelayMs).toBe(backoffDelay(3));
  });

  it("keeps polling at the base cadence while the phone has not finished", () => {
    const tick = decideCourierWatchTick({
      attempts: 5,
      visible: true,
      elapsedMs: 5000,
      outcome: observation({ started: true }),
    });
    expect(tick.phase).toBe("waiting");
    expect(tick.nextDelayMs).toBe(backoffDelay(0));
    expect(tick.attempts).toBe(0);
  });
});
