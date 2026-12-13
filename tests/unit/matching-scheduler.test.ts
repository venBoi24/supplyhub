// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createTickScheduler } from "@/features/delivery/tick-scheduler";
import { shouldRunInlineScheduler } from "@/server/delivery/matching-background";

describe("matching tick scheduler", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("runs the sweep on every interval but only once however often it is started", async () => {
    const tick = vi.fn(async () => {});
    const scheduler = createTickScheduler({ intervalMs: 1000, tick });

    scheduler.start();
    scheduler.start();
    expect(scheduler.running).toBe(true);

    await vi.advanceTimersByTimeAsync(3000);
    expect(tick).toHaveBeenCalledTimes(3);

    scheduler.stop();
    expect(scheduler.running).toBe(false);
    await vi.advanceTimersByTimeAsync(3000);
    expect(tick).toHaveBeenCalledTimes(3);
  });

  it("skips an interval that a slow sweep is still occupying", async () => {
    let release: () => void = () => {};
    const tick = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const scheduler = createTickScheduler({ intervalMs: 1000, tick });

    scheduler.start();
    await vi.advanceTimersByTimeAsync(2000);
    expect(tick).toHaveBeenCalledTimes(1);

    release();
    await vi.advanceTimersByTimeAsync(1000);
    expect(tick).toHaveBeenCalledTimes(2);

    scheduler.stop();
  });

  it("reports a failed sweep and keeps the schedule alive", async () => {
    const failure = new Error("database unavailable");
    const tick = vi.fn().mockRejectedValueOnce(failure).mockResolvedValue(undefined);
    const onError = vi.fn();
    const scheduler = createTickScheduler({ intervalMs: 1000, tick, onError });

    scheduler.start();
    await vi.advanceTimersByTimeAsync(1000);
    expect(onError).toHaveBeenCalledWith(failure);

    await vi.advanceTimersByTimeAsync(1000);
    expect(tick).toHaveBeenCalledTimes(2);

    scheduler.stop();
  });
});

describe("inline scheduler policy", () => {
  it("runs by default on long-lived servers", () => {
    expect(
      shouldRunInlineScheduler({ DELIVERY_MATCHING_SCHEDULER: "auto", VERCEL: undefined }),
    ).toBe(true);
  });

  it("leaves serverless deployments to the cron route", () => {
    expect(shouldRunInlineScheduler({ DELIVERY_MATCHING_SCHEDULER: "auto", VERCEL: "1" })).toBe(
      false,
    );
  });

  it("honours an explicit on or off regardless of the platform", () => {
    expect(shouldRunInlineScheduler({ DELIVERY_MATCHING_SCHEDULER: "on", VERCEL: "1" })).toBe(true);
    expect(
      shouldRunInlineScheduler({ DELIVERY_MATCHING_SCHEDULER: "off", VERCEL: undefined }),
    ).toBe(false);
  });
});
