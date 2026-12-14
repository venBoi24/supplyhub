import "server-only";

import {
  courierApplicationLifecycle,
  type CourierLifecycle,
} from "@/features/delivery/courier-status";
import { getDatabase } from "@/server/db/client";

export interface CourierSignInFacts {
  hasProfile: boolean;
  lifecycle: CourierLifecycle | null;
}

/** Reads the stored courier state from the database; never trusts a role or status from the client. */
export async function loadCourierSignInFacts(userId: string): Promise<CourierSignInFacts> {
  const profile = await getDatabase().courierProfile.findUnique({
    where: { userId },
    select: {
      status: true,
      applications: {
        take: 1,
        orderBy: { createdAt: "desc" },
        select: { status: true },
      },
    },
  });

  if (!profile) {
    return { hasProfile: false, lifecycle: null };
  }

  return {
    hasProfile: true,
    lifecycle: courierApplicationLifecycle(profile.status, profile.applications[0]?.status),
  };
}
