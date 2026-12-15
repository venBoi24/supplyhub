import { ExternalLink, Plus, Store } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { StudioBreadcrumb } from "@/components/vendor/studio-breadcrumb";
import {
  StudioNotificationsMenu,
  StudioNotificationsMenuSkeleton,
} from "@/components/vendor/studio-notifications";
import {
  STUDIO_CHROME_GLASS,
  STUDIO_CHROME_GLASS_HIGHLIGHT,
} from "@/components/vendor/studio-glass";
import { LanguageSwitcher } from "@/i18n/language-switcher";
import { getServerI18n } from "@/i18n/server";
import { cn } from "@/lib/utils/cn";

/**
 * The desktop header row: which page the seller is in, the two things they reach for from anywhere, and the
 * bell that carries the unread count.
 *
 * It is an async component wrapped in `Suspense` by the shell so the two reads it needs — the shop row and
 * the inbox — run alongside the page instead of before it. The storefront action is offered only when the shop
 * actually has a public address; a seller still being reviewed has no page to be sent to, and linking to a
 * marketplace index would be a lie about where they are.
 *
 * It is the rail's dark chrome at the top of the page, so its two groups are `relative`: the sheen overlay is
 * positioned, and a positioned sibling paints over static text unless that text is positioned too.
 */
export async function StudioWorkspaceHeader({
  slug,
  canTrade,
}: {
  slug: string | null;
  canTrade: boolean;
}) {
  const { t } = await getServerI18n();

  return (
    <header data-studio-chrome="header" className="sticky top-3 z-30 mb-5 hidden lg:block">
      <div
        className={cn(
          STUDIO_CHROME_GLASS,
          "relative flex min-h-16 flex-wrap items-center gap-3 px-5 py-3",
        )}
      >
        <span aria-hidden="true" className={STUDIO_CHROME_GLASS_HIGHLIGHT} />

        <div className="relative min-w-0">
          <StudioBreadcrumb />
        </div>

        <div className="relative ml-auto flex items-center gap-2">
          {canTrade ? (
            <Link
              href="/vendor/products/new"
              className="inline-flex min-h-9 items-center gap-2 rounded-md bg-foreground px-3 text-xs font-medium text-background transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
            >
              <Plus className="size-4" aria-hidden="true" />
              <span className="hidden xl:inline">{t("studio.addObject")}</span>
            </Link>
          ) : null}

          {slug ? (
            <Link
              href={`/vendors/${slug}`}
              className="inline-flex min-h-9 items-center gap-2 rounded-md border border-border/70 bg-surface-muted/60 px-3 text-xs font-medium transition-colors hover:border-border-strong focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <Store className="size-4" aria-hidden="true" />
              <span className="hidden xl:inline">{t("studio.viewStorefront")}</span>
              <ExternalLink
                className="size-3.5 shrink-0 text-muted-foreground xl:hidden"
                aria-hidden="true"
              />
            </Link>
          ) : null}

          <Suspense fallback={<StudioNotificationsMenuSkeleton />}>
            <StudioNotificationsMenu />
          </Suspense>

          <LanguageSwitcher compact />
        </div>
      </div>
    </header>
  );
}

export function StudioWorkspaceHeaderSkeleton() {
  return <div aria-hidden="true" className="hidden h-16 min-h-16 rounded-[24px] lg:block" />;
}
