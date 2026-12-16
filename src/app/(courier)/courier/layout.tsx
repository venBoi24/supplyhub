import type { ReactNode } from "react";

export default function DeliveryRoleLayout({ children }: { children: ReactNode }) {
  return (
    <div className="courier-app flex min-h-dvh flex-col bg-background text-foreground">
      {children}
    </div>
  );
}
