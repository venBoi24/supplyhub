import { createHash, timingSafeEqual } from "node:crypto";

import { NextResponse } from "next/server";

import { getServerEnv } from "@/lib/config/env";
import { logger } from "@/lib/logging/logger";
import { tickMatching } from "@/server/delivery/matching";
import { pruneLocationHistoryBestEffort } from "@/server/delivery/location";

/**
 * Platform-scheduler entry point for the delivery sweeps. Long-lived servers run the
 * same work in-process (`instrumentation.ts`); this route is what a serverless
 * deployment calls on a schedule. It authenticates with `DELIVERY_CRON_SECRET` and does
 * nothing when that secret is unset, so an unconfigured deployment exposes no door.
 */

const NO_STORE = {
  "Cache-Control": "private, no-store, max-age=0",
} as const;

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

function authorized(request: Request, secret: string): boolean {
  const header = request.headers.get("authorization") ?? "";
  const provided = header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
  return provided.length > 0 && timingSafeEqual(digest(provided), digest(secret));
}

export async function GET(request: Request) {
  const env = getServerEnv();
  if (!env.DELIVERY_CRON_SECRET) {
    return NextResponse.json(
      { ok: false, reason: "not_configured" },
      { status: 503, headers: NO_STORE },
    );
  }
  if (!authorized(request, env.DELIVERY_CRON_SECRET)) {
    return NextResponse.json(
      { ok: false, reason: "unauthorized" },
      { status: 401, headers: NO_STORE },
    );
  }

  try {
    const result = await tickMatching();
    const pruned = await pruneLocationHistoryBestEffort();
    return NextResponse.json({ ok: true, ...result, pruned }, { headers: NO_STORE });
  } catch (error) {
    logger.error("delivery.match.cron_failed", { error: String(error) });
    return NextResponse.json({ ok: false, reason: "storage" }, { status: 500, headers: NO_STORE });
  }
}
