import "server-only";

import type { Actor } from "@/server/auth/actor";
import { getDatabase } from "@/server/db/client";
import type { ViewerContext } from "@/server/delivery/access";

/**
 * Build the viewer context used by delivery authorization predicates. Courier and
 * company ids are resolved from the authenticated user, never from request input.
 */
export async function buildViewerContext(actor: Actor): Promise<ViewerContext> {
  const db = getDatabase();

  let courierId: string | null = null;
  let companyId: string | null = null;

  if (actor.role === "COURIER") {
    const courier = await db.courierProfile.findUnique({
      where: { userId: actor.id },
      select: { id: true },
    });
    courierId = courier?.id ?? null;
  } else if (actor.role === "DELIVERY_COMPANY") {
    const company = await db.deliveryCompany.findUnique({
      where: { userId: actor.id },
      select: { id: true },
    });
    companyId = company?.id ?? null;
  }

  return {
    userId: actor.id,
    role: actor.role,
    vendorId: actor.vendor?.id ?? null,
    courierId,
    companyId,
  };
}
