import { LogOut } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { RoleNav, type RoleNavItem } from "@/components/delivery/role-nav";
import { Button } from "@/components/ui/button";
import { signOutAction } from "@/features/identity/actions";
import { LanguageSwitcher } from "@/i18n/language-switcher";
import { getServerI18n } from "@/i18n/server";
import { getSessionActor } from "@/server/auth/session";

export default async function DeliveryRoleLayout({ children }: { children: ReactNode }) {
  const [actor, { t }] = await Promise.all([getSessionActor(), getServerI18n()]);

  const isCourier = actor?.role === "COURIER";
  const isCompany = actor?.role === "DELIVERY_COMPANY";

  const items: RoleNavItem[] = isCourier
    ? [
        { href: "/courier", label: t("delivery.nav.dashboard"), exact: true },
        { href: "/courier/identity", label: t("delivery.nav.identity") },
        { href: "/courier/documents", label: t("delivery.nav.documents") },
        { href: "/courier/profile", label: t("delivery.nav.profile") },
      ]
    : isCompany
      ? [
          { href: "/courier/company", label: t("delivery.nav.company"), exact: true },
          { href: "/courier/company/drivers", label: t("delivery.nav.drivers") },
          { href: "/courier/company/vehicles", label: t("delivery.nav.vehicles") },
        ]
      : [];

  const roleLabel = isCompany
    ? t("delivery.nav.company")
    : isCourier
      ? t("delivery.nav.courier")
      : t("delivery.nav.delivery");

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="sticky top-0 z-40 border-b border-border bg-surface">
        <div className="mx-auto flex min-h-16 w-full max-w-[1180px] flex-wrap items-center gap-x-3 gap-y-2 py-2 sm:px-6">
          <Link
            href="/"
            aria-label={t("delivery.nav.homeAria")}
            className="inline-flex shrink-0 items-center justify-center rounded-[4px] border border-current px-2 py-1 font-display text-[1.05rem] font-semibold focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none"
          >
            S
          </Link>

          <div className="min-w-0">
            <p className="truncate text-[0.8125rem] leading-tight font-semibold tracking-[-0.01em]">
              SupplyHub
            </p>
            <p className="truncate text-[0.625rem] leading-tight text-muted-foreground">
              {roleLabel}
            </p>
          </div>

          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            <LanguageSwitcher compact />
            {actor ? (
              <>
                <div className="hidden min-w-0 text-right sm:block">
                  <p className="truncate text-xs font-medium">{actor.name}</p>
                  <p className="truncate text-[0.6875rem] text-muted-foreground">{actor.email}</p>
                </div>
                <form action={signOutAction}>
                  <Button type="submit" variant="secondary" size="sm">
                    <LogOut className="size-4" aria-hidden="true" />
                    <span className="hidden sm:inline">{t("account.signOut")}</span>
                  </Button>
                </form>
              </>
            ) : (
              <Button asChild size="sm">
                <Link href="/sign-in?next=%2Fcourier">{t("delivery.nav.signIn")}</Link>
              </Button>
            )}
          </div>
        </div>
      </header>

      {items.length > 0 ? <RoleNav items={items} ariaLabel={t("delivery.nav.aria")} /> : null}

      <main id="main" className="flex-1">
        <div className="mx-auto w-full max-w-[1180px] px-4 py-6 sm:px-6 sm:py-8">{children}</div>
      </main>
    </div>
  );
}
