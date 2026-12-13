import Link from "next/link";
import type { ReactNode } from "react";

import {
  MOBILE_PANEL,
  MOBILE_PANEL_DESKTOP_RESET,
  MOBILE_TOP_INSET,
} from "@/components/mobile/mobile-chrome";
import { Button } from "@/components/ui/button";
import { SkipLink } from "@/components/storefront/skip-link";
import { LanguageSwitcher } from "@/i18n/language-switcher";
import { getServerI18n } from "@/i18n/server";
import { cn } from "@/lib/utils/cn";

/**
 * The frame around seller registration: the SupplyHub bar and a single centered column, the same
 * shape a courier applicant gets at `/courier/register/*`.
 *
 * It is deliberately not the studio shell. The studio shell hides its navigation and dock until an
 * application is approved, but it still leads with the studio's own name and account menu, and
 * someone on page one has no studio yet — they are choosing to open one.
 *
 * The seller flow only lives here for as long as it takes to create the account. Everything after
 * that is the existing `/vendor/onboarding/*` surface, which already renders in this frame's shape.
 */
export default async function SellerRegisterLayout({ children }: { children: ReactNode }) {
  const { t } = await getServerI18n();

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <SkipLink />
      <header className="relative z-40 lg:sticky lg:top-0 lg:border-b lg:border-border lg:bg-surface">
        <div className={MOBILE_TOP_INSET}>
          <div
            className={cn(
              MOBILE_PANEL,
              "mx-auto flex min-h-16 w-full max-w-[1180px] flex-nowrap items-center gap-3 px-2",
              "sm:px-4 lg:flex-wrap lg:px-6",
              MOBILE_PANEL_DESKTOP_RESET,
            )}
          >
            <Link
              href="/"
              aria-label={t("nav.homeAria")}
              className="inline-flex shrink-0 items-center justify-center rounded-[4px] border border-current px-2 py-1 font-display text-[1.05rem] font-semibold focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none lg:ring-offset-surface"
            >
              S
            </Link>

            <div className="min-w-0">
              <p className="truncate text-[0.8125rem] leading-tight font-semibold tracking-[-0.01em]">
                SupplyHub
              </p>
              {/* The role word, the way the courier bar reads "Courier" under the same mark. An
                  applicant has no studio yet, so naming the studio here would describe a place they
                  have not reached. */}
              <p className="truncate text-[0.625rem] leading-tight text-muted-foreground">
                {t("account.role.vendor")}
              </p>
            </div>

            <div className="ml-auto flex items-center justify-end gap-2">
              <LanguageSwitcher compact />
              <Button asChild size="sm">
                <Link href="/sign-in?next=%2Fvendor%2Fonboarding">{t("account.signIn")}</Link>
              </Button>
            </div>
          </div>
        </div>
      </header>

      <main id="main" className="flex-1">
        {/* `mobile-fields` is the app-wide 16px-below-`lg` rule in `globals.css`: a seller typing an
            email and a password on a phone gets a field iOS will not zoom the page to focus. The
            viewport itself stays pinch-zoomable. */}
        <div className="mobile-fields mx-auto w-full max-w-[1180px] px-4 py-6 sm:px-6 sm:py-8">
          {children}
        </div>
      </main>
    </div>
  );
}

export const instant = false;
