import { Suspense, type ReactNode } from "react";
import { redirect } from "next/navigation";

import { AdminBottomNav } from "@/components/admin/admin-bottom-nav";
import {
  AdminNotificationsMenu,
  AdminNotificationsMenuSkeleton,
} from "@/components/admin/admin-notifications-menu";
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
    // Below `lg` the admin top bar is a floating panel in the page's own flow, so it reserves its height
    // the way the storefront and studio rows do; only the bottom dock is pinned, and `bottom-nav-clearance`
    // is the shared number for it — the bar's 4.5rem plus the 0.75rem it keeps off the bottom edge, plus
    // the device's home indicator. At `lg` the clearance stops applying and the desktop layout is exactly
    // what it was.
    <div className="min-h-dvh bg-background">
      <AdminHeader
        adminName={actor.name}
        adminEmail={actor.email}
        notifications={
          <Suspense fallback={<AdminNotificationsMenuSkeleton />}>
            <AdminNotificationsMenu />
          </Suspense>
        }
      />

      <div className="lg:flex">
        <AdminSidebar />
        <div className="min-w-0 flex-1">
          {/* The filter selects and decision notes an administrator types on a phone, held at 16px
              below `lg` by the app-wide `.mobile-fields` rule so focusing one never zooms the page. */}
          <main className="mobile-fields bottom-nav-clearance min-w-0">{children}</main>
        </div>
      </div>

      <AdminBottomNav />
    </div>
  );
}
