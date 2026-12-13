/**
 * Interval runner for the courier-matching sweep. Kept free of server imports so it can
 * be exercised with fake timers; the caller owns what a tick does and how errors are
 * reported. Ticks never overlap: a slow sweep simply skips the slot it runs into.
 */

export interface TickSchedulerOptions {
  intervalMs: number;
  tick: () => Promise<void>;
  onError?: (error: unknown) => void;
}

export interface TickScheduler {
  start: () => void;
  stop: () => void;
  readonly running: boolean;
}

export function createTickScheduler(options: TickSchedulerOptions): TickScheduler {
  let timer: ReturnType<typeof setInterval> | undefined;
  let inFlight = false;

  return {
    get running() {
      return timer !== undefined;
    },
    start() {
      if (timer !== undefined) return;

      timer = setInterval(() => {
        if (inFlight) return;
        inFlight = true;
        options
          .tick()
          .catch((error: unknown) => options.onError?.(error))
          .finally(() => {
            inFlight = false;
          });
      }, options.intervalMs);

      // A background sweep must never keep a Node process (or a test run) alive.
      const handle = timer as unknown as { unref?: () => void };
      handle.unref?.();
    },
    stop() {
      if (timer === undefined) return;
      clearInterval(timer);
      timer = undefined;
    },
  };
}
