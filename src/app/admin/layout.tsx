import type { ReactNode } from "react";
import { redirect } from "next/navigation";

import { AdminBottomNav } from "@/components/admin/admin-bottom-nav";
import { AdminHeader } from "@/components/admin/admin-header";
import { AdminSidebar } from "@/components/admin/admin-sidebar";
import { canPerformAdminAction } from "@/server/auth/policies";
import { getSessionActor } from "@/server/auth/session";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const actor = await getSessionActor();

  if (!actor || !canPerformAdminAction(actor)) {
    redirect("/sign-in?next=%2Fadmin");
  }

  return (
    // Below `lg` both admin bars are pinned to the viewport with `position: fixed`, so they take up no
    // space of their own in this flow. `.admin-shell` puts the top bar's height back above the content
    // (see the clearance block in `globals.css`); at `lg` it stops applying, because the desktop header
    // is sticky and reserves its own room by being in the flow.
    <div className="admin-shell min-h-dvh bg-background">
      <AdminHeader adminName={actor.name} adminEmail={actor.email} />

      <div className="lg:flex">
        <AdminSidebar />
        <div className="min-w-0 flex-1">
          {/* The floating bottom bar is lifted by the device's own safe-area inset, so the content has
              to be cleared by the same amount or the last row hides under the glass. */}
          <main className="min-w-0 pb-[calc(7rem+env(safe-area-inset-bottom))] lg:pb-0">
            {children}
          </main>
        </div>
      </div>

      <AdminBottomNav />
    </div>
  );
}
