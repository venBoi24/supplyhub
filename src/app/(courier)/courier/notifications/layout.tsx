import type { ReactNode } from "react";

import { CourierApplicationShell } from "@/components/delivery/courier-application-shell";
import { CourierWorkspaceShell } from "@/components/delivery/courier-workspace-shell";
import { requireCourier } from "@/server/auth/guards";
import { getDatabase } from "@/server/db/client";

export default async function CourierNotificationsLayout({ children }: { children: ReactNode }) {
  const { actor, courierId } = await requireCourier("/courier/notifications");
  const profile = await getDatabase().courierProfile.findUnique({
    where: { id: courierId },
    select: { status: true },
  });
  const approved = profile?.status === "APPROVED" && actor.status === "ACTIVE";

  if (approved) {
    return (
      <CourierWorkspaceShell actor={{ id: actor.id, name: actor.name, email: actor.email }}>
        {children}
      </CourierWorkspaceShell>
    );
  }

  return <CourierApplicationShell>{children}</CourierApplicationShell>;
}

export const instant = false;
