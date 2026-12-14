import type { ReactNode } from "react";

import { CourierWorkspaceShell } from "@/components/delivery/courier-workspace-shell";
import { requireApprovedCourier } from "@/server/auth/guards";

export default async function CourierWorkspaceLayout({ children }: { children: ReactNode }) {
  const { actor } = await requireApprovedCourier("/courier");

  return (
    <CourierWorkspaceShell actor={{ id: actor.id, name: actor.name, email: actor.email }}>
      {children}
    </CourierWorkspaceShell>
  );
}

export const instant = false;
