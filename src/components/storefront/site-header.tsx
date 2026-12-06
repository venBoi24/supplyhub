import { Search } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { listCategorySummaries, listVendorSummaries } from "@/features/catalog/queries";
import { NotificationBell } from "@/features/experience/widgets/notification-bell";
import { SearchAutocomplete } from "@/features/experience/widgets/search-autocomplete";
import { LanguageSwitcher } from "@/i18n/language-switcher";
import { getServerI18n } from "@/i18n/server";

import { AnnouncementBar } from "./announcement-bar";
import { AccountMenu } from "./account-menu";
import { CartLink } from "./cart-link";
import { DepartmentMenu } from "./department-menu";
import { MobileNav } from "./mobile-nav";
import { PageShell } from "./page-shell";
import { Wordmark } from "./wordmark";

export async function SiteHeader() {
  const [categories, vendors] = await Promise.all([listCategorySummaries(), listVendorSummaries()]);
  const { t } = await getServerI18n();

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/90 backdrop-blur-md supports-[backdrop-filter]:bg-background/75">
      <AnnouncementBar />
      <PageShell className="flex h-18 items-center gap-3 sm:gap-4">
        <MobileNav categories={categories} vendors={vendors} />

        <Link
          href="/"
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
            <Link href="/delivery">{t("nav.delivery")}</Link>
          </Button>
          <Button asChild variant="ghost" size="sm" className="px-3 font-normal">
            <Link href="/vendors">{t("nav.studios")}</Link>
          </Button>
          <Button asChild variant="ghost" size="sm" className="px-3 font-normal">
            <Link href="/experience">{t("nav.buyerProtection")}</Link>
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
          <NotificationBell />
          <AccountMenu />
          <CartLink />
        </div>
      </PageShell>
    </header>
  );
}
