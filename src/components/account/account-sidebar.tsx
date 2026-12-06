import { Store, Truck } from "lucide-react";
import Link from "next/link";

import { SubmitButton } from "@/components/forms/submit-button";
import { AccountNav } from "@/components/account/account-nav";
import { Badge } from "@/components/ui/badge";
import { signOutAction } from "@/features/identity/actions";
import type { UserStatus } from "@/generated/prisma/enums";
import { getServerI18n } from "@/i18n/server";
import { initialsFor } from "@/lib/utils/initials";

export interface AccountSidebarProfile {
  name: string;
  email: string;
  role: string;
  status: UserStatus;
  emailVerifiedAt: Date | null;
  vendor: { name: string } | null;
}

const RAIL_ITEM =
  "flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-surface-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none";

/**
 * The account shell's navigation rail, desktop only. Below `lg` the destinations move to
 * the fixed account bottom bar and the identity block plus alerts move to the account
 * toolbar, so nothing here needs a mobile shape.
 */
export async function AccountSidebar({
  profile,
  unreadCount,
}: {
  profile: AccountSidebarProfile;
  unreadCount: number;
}) {
  const { t } = await getServerI18n();

  const workspaceLinks = [
    // The studio link follows the vendor row: `role` only becomes VENDOR once an administrator
    // approves the shop, and an applicant mid-onboarding needs the rail link to reach the step
    // they are working on. `/vendor` dispatches on the persisted state.
    profile.vendor
      ? { href: "/vendor", label: t("account.studioWorkspace"), icon: Store }
      : null,
    profile.role === "ADMIN"
      ? { href: "/admin/vendors", label: t("account.vendorApplications"), icon: Store }
      : null,
    profile.role === "COURIER"
      ? { href: "/courier", label: t("account.courierWorkspace"), icon: Store }
      : null,
  ].filter((entry): entry is { href: string; label: string; icon: typeof Store } => Boolean(entry));

  return (
    <aside className="hidden lg:sticky lg:top-24 lg:block lg:self-start">
      <div className="flex flex-col gap-5 rounded-xl border border-border bg-surface p-4">
        <div className="space-y-3">
          <div className="flex min-w-0 items-start gap-3">
            <span
              aria-hidden="true"
              className="grid size-11 shrink-0 place-items-center rounded-[5px] border border-clay/30 bg-paper font-display text-sm font-semibold text-clay"
            >
              {initialsFor(profile.name)}
            </span>
            <div className="min-w-0">
              <p className="truncate font-display text-sm leading-tight font-medium tracking-[-0.02em]">
                {profile.name}
              </p>
              <p className="mt-0.5 truncate text-xs leading-tight text-muted-foreground">
                {profile.email}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {profile.status === "ACTIVE" ? (
              <Badge tone="success">{t("account.active")}</Badge>
            ) : (
              <Badge tone="danger">{t("account.suspended")}</Badge>
            )}
            {profile.emailVerifiedAt ? (
              <Badge tone="neutral">{t("account.emailVerified")}</Badge>
            ) : (
              <Badge tone="accent">{t("account.needsAttention")}</Badge>
            )}
          </div>
        </div>

        <AccountNav variant="rail" unreadCount={unreadCount} />

        <div className="space-y-1 border-t border-border pt-4">
          <p className="eyebrow px-3 pb-1 text-muted-foreground">{t("account.shell.more")}</p>
          <Link href="/account/deliveries" className={RAIL_ITEM}>
            <Truck className="size-4 shrink-0" aria-hidden="true" />
            {t("account.shell.deliveries")}
          </Link>
          {workspaceLinks.map(({ href, label, icon: Icon }) => (
            <Link key={href} href={href} className={RAIL_ITEM}>
              <Icon className="size-4 shrink-0" aria-hidden="true" />
              {label}
            </Link>
          ))}
        </div>

        <form action={signOutAction} className="border-t border-border pt-4">
          <SubmitButton
            pendingLabel={t("account.signingOut")}
            variant="ghost"
            size="sm"
            className="justify-start text-muted-foreground hover:text-foreground"
          >
            {t("account.signOut")}
          </SubmitButton>
        </form>
      </div>
    </aside>
  );
}
