import { NextResponse } from "next/server";
import { z } from "zod";

import { logger } from "@/lib/logging/logger";
import { getSessionActor } from "@/server/auth/session";
import { getDatabase } from "@/server/db/client";
import { publishCourierLocation } from "@/server/delivery/location";

/**
 * The assigned courier's position report. The browser only ever sends what its device
 * measured; the server refuses anything outside the active delivery window and never
 * invents a position. Answers carry no location data back.
 */

const NO_STORE = {
  "Cache-Control": "private, no-store, max-age=0",
  Vary: "Cookie",
} as const;

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

const bodySchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracyMeters: z.number().int().min(0).max(100_000).nullish(),
});

export async function POST(request: Request, { params }: { params: Promise<{ shipmentId: string }> }) {
  const actor = await getSessionActor();
  if (!actor) return json({ ok: false, reason: "unauthenticated" }, 401);
  if (actor.role !== "COURIER") return json({ ok: false, reason: "forbidden" }, 403);

  const { shipmentId } = await params;

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return json({ ok: false, reason: "invalid_input" }, 400);
  }
  const parsed = bodySchema.safeParse(payload);
  if (!parsed.success) return json({ ok: false, reason: "invalid_input" }, 400);

  const courier = await getDatabase().courierProfile.findUnique({
    where: { userId: actor.id },
    select: { id: true },
  });
  if (!courier) return json({ ok: false, reason: "not_found" }, 404);

  try {
    const result = await publishCourierLocation({
      shipmentId,
      courierId: courier.id,
      latitude: parsed.data.latitude,
      longitude: parsed.data.longitude,
      accuracyMeters: parsed.data.accuracyMeters ?? null,
    });
    if (!result.ok) {
      const status = result.error === "not_found" ? 404 : result.error === "forbidden" ? 403 : 409;
      return json({ ok: false, reason: result.error }, status);
    }
    return json({ ok: true, recordedAt: result.recordedAt.toISOString() });
  } catch (error) {
    logger.error("delivery.location.route_failed", {
      shipmentId,
      actorId: actor.id,
      error: String(error),
    });
    return json({ ok: false, reason: "storage" }, 500);
  }
}
