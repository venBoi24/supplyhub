"use client";

import { ChevronRight } from "lucide-react";
import { usePathname } from "next/navigation";

import { activeStudioTab, studioSidebarTabs } from "@/components/vendor/studio-tabs";
import { useI18n } from "@/i18n/client";

/**
 * Where the seller is standing, spelled out from the navigation table rather than from the URL.
 *
 * The destination owning the longest prefix of the path wins, so `/vendor/orders/9f2…` reads as Orders and
 * `/vendor/settings/security` as Settings. A detail page adds its own segment beneath that, taken from the
 * path rather than invented, because the only honest name for a record the seller is looking at is the
 * reference on it.
 */
export function StudioBreadcrumb({ detail }: { detail?: string }) {
  const pathname = usePathname();
  const { t } = useI18n();
  const active = activeStudioTab(pathname);

  if (!active) {
    return (
      <p className="min-w-0 truncate font-display text-[0.9375rem] font-semibold tracking-[-0.02em]">
        {t("studio.nav.dashboard")}
      </p>
    );
  }

  const isDashboard = active.href === studioSidebarTabs[0]?.href;
  /** Only a page that names its own record trails; an index is one crumb, and one crumb is the title. */
  const trail = !isDashboard && Boolean(detail);

  return (
    <nav aria-label={t("studio.nav.breadcrumb")} className="min-w-0">
      <ol className="flex min-w-0 items-center gap-1.5 text-[0.8125rem]">
        <li
          className={
            trail
              ? "shrink-0 text-muted-foreground"
              : "min-w-0 truncate font-display font-semibold tracking-[-0.02em]"
          }
        >
          {t(active.labelKey)}
        </li>
        {trail ? (
          <>
            <li aria-hidden="true">
              <ChevronRight className="size-3.5 text-muted-foreground/70" />
            </li>
            <li className="min-w-0 truncate font-display font-semibold tracking-[-0.02em]">
              {detail}
            </li>
          </>
        ) : null}
      </ol>
    </nav>
  );
}
