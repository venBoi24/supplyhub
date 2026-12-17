import { Suspense } from "react";

import { redirect } from "next/navigation";

import { AccountNav } from "@/components/account/account-nav";
import { AccountSidebar } from "@/components/account/account-sidebar";
import { AccountToolbar } from "@/components/account/account-toolbar";
import { AccountViewScope } from "@/components/account/account-view-scope";
import { CompactAccountFooter } from "@/components/account/compact-account-footer";
import { PageShell } from "@/components/storefront/page-shell";
import { Skeleton } from "@/components/ui/skeleton";
import { countUnreadAccountNotifications } from "@/features/account/notifications";
import { getAccountProfile } from "@/features/identity/queries";
import { courierWorkspaceFor } from "@/server/auth/policies";
import { requireActor } from "@/server/auth/guards";

/**
 * The buyer account shell: the same frame the seller studio is built from — a floating glass rail
 * inset from the edge on desktop, a floating identity row on a phone, and the page content in one
 * fluid column that never needs a sideways scroll.
 *
 * Child pages render their own headings but never their own container, so every destination lines
 * up with the navigation.
 */
export default async function AccountLayout({ children }: LayoutProps<"/account">) {
  const actor = await requireActor("/account");

  // The buyer account surface is not a courier's home. A signed-in delivery person always belongs
  // in the courier workspace — a pending or unsubmitted applicant included, where `/courier`
  // shows a locked dashboard and the step that finishes the application rather than buyer panels.
  // Enforced here, on the server, so a bookmark or a stale post-login `next` cannot reopen it.
  const courierWorkspace = courierWorkspaceFor(actor.role);
  if (courierWorkspace) {
    redirect(courierWorkspace);
  }

  const profile = await getAccountProfile(actor.id);

  if (!profile) {
    redirect("/sign-in?next=/account");
  }

  const unreadCount = await countUnreadAccountNotifications(actor.id);

  return (
    // Below `lg` the account bar is fixed over the page, so the account shell reserves the
    // room for it and the storefront main stands its own clearance down on these routes.
    <div className="account-bar-clearance flex min-h-full flex-col">
      <AccountViewScope />

      <PageShell className="py-4 sm:py-6 lg:py-5">
        <AccountToolbar profile={profile} unreadCount={unreadCount} className="mb-4 lg:mb-0" />

        <div className="lg:flex lg:items-start lg:gap-1">
          <AccountSidebar profile={profile} unreadCount={unreadCount} />
          <div className="min-w-0 flex-1 lg:py-1">
            <Suspense fallback={<AccountColumnSkeleton />}>{children}</Suspense>
          </div>
        </div>
      </PageShell>

      <CompactAccountFooter />

      <AccountNav variant="bottom" />
    </div>
  );
}

// The account shell reads the session and the locale cookie for every request, so it
// cannot be prerendered. Allow the segment to block instead of forcing a static shell.
export const instant = false;

function AccountColumnSkeleton() {
  return (
    <div aria-hidden="true" className="space-y-6">
      <div className="space-y-3">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-10 w-72 max-w-full" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
      </div>
      <Skeleton className="h-64 rounded-xl" />
    </div>
  );
}
