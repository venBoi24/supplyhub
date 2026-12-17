import { LogOut, Store } from "lucide-react";
import Link from "next/link";

import { AccountNav, ACCOUNT_NAV_ITEM_CLASS } from "@/components/account/account-nav";
import { CONSOLE_GLASS, CONSOLE_GLASS_HIGHLIGHT } from "@/components/console/console-glass";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { Badge } from "@/components/ui/badge";
import type { UserStatus } from "@/generated/prisma/enums";
import { LanguageSwitcher } from "@/i18n/language-switcher";
import { getServerI18n } from "@/i18n/server";
import { cn } from "@/lib/utils/cn";
import { initialsFor } from "@/lib/utils/initials";

export interface AccountSidebarProfile {
  name: string;
  email: string;
  role: string;
  status: UserStatus;
  emailVerifiedAt: Date | null;
  vendor: { name: string } | null;
}

/**
 * The account shell's navigation rail, desktop only: the same floating console the seller studio is
 * built from — a navy glass panel inset from the viewport edge, sticky, internally scrollable, with
 * the buyer's plate on top and their exits at the foot.
 *
 * Below `lg` the destinations move to the fixed account bottom bar and the identity block plus alerts
 * move to the account toolbar, so nothing here needs a mobile shape.
 *
 * Every buyer destination sits in one list — nothing is parked behind a second menu —
 * and a role's own workspace follows it for the accounts that have one.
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
    profile.vendor ? { href: "/vendor", label: t("account.studioWorkspace"), icon: Store } : null,
    profile.role === "ADMIN"
      ? { href: "/admin/vendors", label: t("account.vendorApplications"), icon: Store }
      : null,
  ].filter((entry): entry is { href: string; label: string; icon: typeof Store } => Boolean(entry));

  const suspended = profile.status !== "ACTIVE";

  return (
    <aside
      data-account-chrome="rail"
      className="hidden w-[clamp(260px,17.5vw,304px)] shrink-0 p-3 pr-1 lg:sticky lg:top-[4.75rem] lg:block lg:h-[calc(100dvh-5.5rem)] lg:max-h-[calc(100dvh-5.5rem)]"
    >
      <div className={cn("relative flex h-full min-h-0 flex-col overflow-hidden", CONSOLE_GLASS)}>
        <span aria-hidden="true" className={CONSOLE_GLASS_HIGHLIGHT} />

        {/* The plate is the buyer, not the platform: the first thing a buyer reads is whose account
            this is and whether it is in good standing today. */}
        <div className="relative flex min-h-16 shrink-0 items-center gap-3 border-b border-border/50 px-4 py-3.5">
          <span
            aria-hidden="true"
            className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent font-display text-lg font-bold text-accent-foreground"
          >
            <span className="truncate">{initialsFor(profile.name)}</span>
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate font-display text-base leading-tight font-semibold tracking-[-0.02em]">
              {profile.name}
            </p>
            <span className="mt-1 flex min-w-0 items-center gap-2">
              <span
                aria-hidden="true"
                className={cn(
                  "size-2 shrink-0 rounded-full",
                  suspended ? "bg-danger" : "bg-success",
                )}
              />
              <span className="min-w-0 truncate text-[0.6875rem] font-medium tracking-[0.12em] text-muted-foreground uppercase">
                {suspended ? t("account.suspended") : t("account.active")}
              </span>
            </span>
          </div>
        </div>

        <AccountNav
          variant="rail"
          unreadCount={unreadCount}
          className="relative flex min-h-0 flex-1 [scrollbar-width:thin] gap-1.5 overflow-y-auto overscroll-contain p-2.5"
        >
          {workspaceLinks.length > 0 ? (
            <div className="mt-3 space-y-1.5 border-t border-border/50 pt-3">
              <p className="eyebrow px-3 pb-1 text-muted-foreground">
                {t("account.workspaceHeading")}
              </p>
              {workspaceLinks.map(({ href, label, icon: Icon }) => (
                <Link
                  key={href}
                  href={href}
                  className={`${ACCOUNT_NAV_ITEM_CLASS} text-muted-foreground hover:bg-surface-muted hover:text-foreground`}
                >
                  <Icon className="size-4.5 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 truncate">{label}</span>
                </Link>
              ))}
            </div>
          ) : null}
        </AccountNav>

        <div className="relative shrink-0 space-y-3 border-t border-border/50 p-3">
          <div className="flex items-center gap-3 rounded-[1rem] border border-border/60 bg-surface-sunken/40 p-3">
            <span
              aria-hidden="true"
              className="grid size-9 shrink-0 place-items-center rounded-full bg-accent text-xs font-bold text-accent-foreground"
            >
              {initialsFor(profile.name)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-semibold">{profile.name}</span>
              <span className="block truncate text-[0.6875rem] text-muted-foreground">
                {profile.email}
              </span>
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {profile.emailVerifiedAt ? (
              <Badge tone="neutral">{t("account.emailVerified")}</Badge>
            ) : (
              <Badge tone="accent">{t("account.needsAttention")}</Badge>
            )}
          </div>

          <div className="flex items-center justify-between gap-2">
            <LanguageSwitcher compact />
            <SignOutButton
              label={t("account.signOut")}
              pendingLabel={t("account.signingOut")}
              errorLabel={t("account.signOutFailed")}
              variant="secondary"
              size="sm"
              className="text-foreground"
              icon={<LogOut className="size-4" aria-hidden="true" />}
            />
          </div>
        </div>
      </div>
    </aside>
  );
}
