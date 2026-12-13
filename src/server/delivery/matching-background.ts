import "server-only";

import { createTickScheduler, type TickScheduler } from "@/features/delivery/tick-scheduler";
import { getServerEnv, type ServerEnv } from "@/lib/config/env";
import { logger } from "@/lib/logging/logger";
import { tickMatching } from "@/server/delivery/matching";
import { pruneLocationHistoryBestEffort } from "@/server/delivery/location";

/**
 * Runs the delivery sweeps on a timer so a lapsed 20-second offer advances to the next
 * driver without any seller panel or courier tab being open, and expired location trail
 * rows are dropped. Started once per server instance from `instrumentation.ts`; serverless
 * deployments skip it and hit `POST/GET /api/delivery/matching/cron` from their platform
 * scheduler instead.
 */

const registry = globalThis as { __supplyhubMatchingScheduler?: TickScheduler };

export function shouldRunInlineScheduler(
  env: Pick<ServerEnv, "DELIVERY_MATCHING_SCHEDULER" | "VERCEL">,
): boolean {
  if (env.DELIVERY_MATCHING_SCHEDULER === "off") return false;
  if (env.DELIVERY_MATCHING_SCHEDULER === "on") return true;
  return env.VERCEL !== "1";
}

export function startBackgroundMatching(): void {
  if (registry.__supplyhubMatchingScheduler) return;

  const env = getServerEnv();
  if (!shouldRunInlineScheduler(env)) return;

  const scheduler = createTickScheduler({
    intervalMs: env.DELIVERY_MATCHING_TICK_MS,
    tick: async () => {
      const result = await tickMatching();
      if (result.expired > 0) {
        logger.info("delivery.match.swept", result);
      }
      await pruneLocationHistoryBestEffort();
    },
    onError: (error) => {
      logger.error("delivery.match.scheduler_error", { error: String(error) });
    },
  });

  registry.__supplyhubMatchingScheduler = scheduler;
  scheduler.start();
  logger.info("delivery.match.scheduler_started", {
    intervalMs: env.DELIVERY_MATCHING_TICK_MS,
    mode: env.DELIVERY_MATCHING_SCHEDULER,
  });
}
