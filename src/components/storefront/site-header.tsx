import { Search } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { listCategorySummaries, listVendorSummaries } from "@/features/catalog/queries";
import { SearchAutocomplete } from "@/components/storefront/search-autocomplete";
import { LanguageSwitcher } from "@/i18n/language-switcher";
import { brandHref } from "@/lib/navigation/brand-href";
import {
  MOBILE_PANEL,
  MOBILE_PANEL_DESKTOP_RESET,
  MOBILE_TOP_INSET,
} from "@/components/mobile/mobile-chrome";
import { getServerI18n } from "@/i18n/server";
import { getSessionActor } from "@/server/auth/session";
import { cn } from "@/lib/utils/cn";

import { AnnouncementBar } from "./announcement-bar";
import { AccountMenu } from "./account-menu";
import { CartLink } from "./cart-link";
import { DepartmentMenu } from "./department-menu";
import { MobileNav } from "./mobile-nav";
import { NotificationsBell } from "./notifications-bell";
import { PageShell } from "./page-shell";
import { Wordmark } from "./wordmark";

export async function SiteHeader() {
  const [categories, vendors, actor] = await Promise.all([
    listCategorySummaries(),
    listVendorSummaries(),
    getSessionActor(),
  ]);
  const { t } = await getServerI18n();

  // A buyer who is already signed in opened SupplyHub to work, not to be sold the idea
  // again, so the brand takes them to their account. Guests keep the landing page.
  const homeHref = brandHref(actor);

  return (
    // Below `lg` the row is a floating panel: inset from the screen edges, rounded, navy glass, and
    // left in the document flow so it scrolls away with the page instead of following the shopper.
    // At `lg` every one of those decorations is switched off and the header goes back to being the
    // sticky, bordered, blurred bar it has always been — the desktop row is untouched.
    <header className="relative z-40 lg:sticky lg:top-0 lg:border-b lg:border-border lg:bg-background/90 lg:backdrop-blur-md lg:supports-[backdrop-filter]:bg-background/75">
      <AnnouncementBar />
      <div className={MOBILE_TOP_INSET}>
        <PageShell
          className={cn(
            MOBILE_PANEL,
            "flex h-18 items-center gap-3 px-2 sm:gap-4 sm:px-2 lg:px-8",
            MOBILE_PANEL_DESKTOP_RESET,
          )}
        >
          <MobileNav categories={categories} vendors={vendors} homeHref={homeHref} />

          <Link
            href={homeHref}
            aria-label={t("nav.homeAria")}
            className="mr-1 inline-flex shrink-0 rounded-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
          >
            <Wordmark compact iconOnly className="sm:hidden" />
            <Wordmark className="hidden sm:inline-flex" />
          </Link>

          <nav aria-label={t("nav.primary")} className="ml-4 hidden items-center gap-1 xl:flex">
            <Button asChild variant="ghost" size="sm" className="px-3 font-normal">
              <Link href="/products">{t("nav.shopAll")}</Link>
            </Button>
            <DepartmentMenu categories={categories} />
            <Button asChild variant="ghost" size="sm" className="px-3 font-normal">
              <Link href="/vendors">{t("nav.studios")}</Link>
            </Button>
          </nav>

          <div className="ml-auto flex min-w-0 items-center gap-1 sm:gap-2">
            <div className="hidden min-w-0 flex-1 justify-center md:flex">
              <SearchAutocomplete inputId="header-catalog-search" className="w-full max-w-xl" />
            </div>
            <Link
              href="/search"
              aria-label={t("nav.searchCatalog")}
              className="grid size-11 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-surface-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none md:hidden"
            >
              <Search className="size-5" aria-hidden="true" />
            </Link>
            <LanguageSwitcher compact />
            <NotificationsBell />
            <AccountMenu />
            <CartLink />
          </div>
        </PageShell>
      </div>
    </header>
  );
}
