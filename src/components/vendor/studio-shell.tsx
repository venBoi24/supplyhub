import { Plus } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  MOBILE_PANEL,
  MOBILE_PANEL_DESKTOP_RESET,
  MOBILE_TOP_INSET,
} from "@/components/mobile/mobile-chrome";
import { StudioAccountMenu } from "@/components/vendor/studio-account-menu";
import { StudioNav } from "@/components/vendor/studio-nav";
import { StudioBottomNav } from "@/components/vendor/studio-bottom-nav";
import { VendorStatusBadge } from "@/components/vendors/vendor-status-badge";
import type { VendorStatus } from "@/generated/prisma/enums";
import { LanguageSwitcher } from "@/i18n/language-switcher";
import { getServerI18n } from "@/i18n/server";
import { cn } from "@/lib/utils/cn";

export interface StudioShellProps {
  studio: {
    name: string;
    slug: string | null;
    monogram: string;
    status: VendorStatus | null;
  };
  children: ReactNode;
}

export async function StudioShell({ studio, children }: StudioShellProps) {
  const approved = studio.status === "APPROVED";
  const { t } = await getServerI18n();

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      {/* Below `lg` the studio row is the same floating navy panel as every other role: inset from the
          screen edges and left in the document flow, so it scrolls away with the page. At `lg` the panel
          decorations switch off and the sticky bordered surface bar resumes, exactly as before. */}
      <header className="relative z-40 lg:sticky lg:top-0 lg:border-b lg:border-border lg:bg-surface">
        <div className={MOBILE_TOP_INSET}>
          <div
            className={cn(
              MOBILE_PANEL,
              "mx-auto flex h-16 w-full max-w-[1180px] flex-nowrap items-center gap-3 px-2",
              "sm:px-4 lg:flex-wrap lg:px-6",
              MOBILE_PANEL_DESKTOP_RESET,
            )}
          >
            <Link
              href="/"
              aria-label={t("studio.studioHomeAria")}
              className="inline-flex shrink-0 items-center justify-center rounded-[4px] border border-current px-2 py-1 font-display text-[1.05rem] font-semibold focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none lg:ring-offset-surface"
            >
              S
            </Link>

            <span aria-hidden="true" className="h-6 w-px shrink-0 bg-current/20" />

            <div className="flex min-w-0 items-center gap-2">
              <span
                aria-hidden="true"
                className="hidden size-8 shrink-0 place-items-center rounded-full bg-surface font-display text-[0.6875rem] font-semibold text-primary sm:grid lg:bg-primary lg:text-primary-foreground"
              >
                {studio.monogram}
              </span>
              <div className="min-w-0">
                <p className="truncate text-[0.8125rem] leading-tight font-semibold tracking-[-0.01em]">
                  {studio.name}
                </p>
                <p className="truncate text-[0.625rem] leading-tight text-muted-foreground">
                  {t("studio.ownerAccount")}
                </p>
              </div>
            </div>

            <div className="ml-auto flex items-center gap-2">
              <LanguageSwitcher compact />
              {studio.status ? (
                <VendorStatusBadge
                  status={studio.status}
                  className="rounded-full font-sans text-[0.625rem] font-medium tracking-normal normal-case"
                />
              ) : null}
              {approved && studio.slug ? (
                <Button asChild variant="secondary" size="sm" className="hidden lg:inline-flex">
                  <Link href={`/vendors/${studio.slug}`}>{t("studio.viewStorefront")}</Link>
                </Button>
              ) : null}
              {approved ? (
                <Button
                  asChild
                  size="sm"
                  // The primary variant is brand navy, which disappears on a navy panel, so below `lg`
                  // the chip inverts to a light surface and gives its ink back at `lg`.
                  className="hidden bg-surface text-primary sm:inline-flex lg:bg-primary lg:text-primary-foreground"
                >
                  <Link href="/vendor/products/new">
                    <Plus className="size-4" aria-hidden="true" />
                    <span className="hidden sm:inline">{t("studio.addObject")}</span>
                  </Link>
                </Button>
              ) : null}
              <StudioAccountMenu name={studio.name} slug={studio.slug} />
            </div>
          </div>
        </div>
      </header>

      {approved ? <StudioNav /> : null}

      <main id="main" className="studio-bottom-nav-clearance flex-1">
        {/* `mobile-fields` is the app-wide 16px-below-`lg` rule in `globals.css`: a vendor who edits a
            product or a payout from a phone gets a field iOS will not zoom the page to focus. */}
        <div className="mobile-fields mx-auto w-full max-w-[1180px] px-4 py-6 sm:px-6 sm:py-8">
          {children}
        </div>
      </main>

      {approved ? <StudioBottomNav /> : null}
    </div>
  );
}
