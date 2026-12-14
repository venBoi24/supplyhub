import type { ReactNode } from "react";

import { CourierApplicationShell } from "@/components/delivery/courier-application-shell";

export default function CourierRegisterLayout({ children }: { children: ReactNode }) {
  return <CourierApplicationShell>{children}</CourierApplicationShell>;
}

export const instant = false;
