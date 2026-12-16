import "server-only";

import type { Actor } from "@/server/auth/actor";
import { getDatabase } from "@/server/db/client";
import type { ViewerContext } from "@/server/delivery/access";

/**
 * Build the viewer context used by delivery authorization predicates. The courier id is resolved from the
 * authenticated user, never from request input.
 */
export async function buildViewerContext(actor: Actor): Promise<ViewerContext> {
  const db = getDatabase();

  let courierId: string | null = null;
  if (actor.role === "COURIER") {
    const courier = await db.courierProfile.findUnique({
      where: { userId: actor.id },
      select: { id: true },
    });
    courierId = courier?.id ?? null;
  }

  return {
    userId: actor.id,
    role: actor.role,
    vendorId: actor.vendor?.id ?? null,
    courierId,
  };
}
