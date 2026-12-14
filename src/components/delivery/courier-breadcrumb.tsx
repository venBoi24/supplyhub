"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { activeCourierTab } from "@/components/delivery/courier-tabs";
import { useI18n } from "@/i18n/client";

/**
 * The desktop header's position in the workspace, derived from the one navigation table. A path the rail
 * owns reads as its section — `/courier/shipments/…` reads as My Deliveries — so the breadcrumb never
 * invents a page name the courier cannot navigate to.
 */
export function CourierBreadcrumb() {
  const pathname = usePathname();
  const { t } = useI18n();
  const tab = activeCourierTab(pathname);

  return (
    <nav aria-label={t("delivery.nav.breadcrumbAria")} className="min-w-0">
      <ol className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        <li className="min-w-0">
          <Link
            href="/courier"
            className="rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            {t("delivery.nav.courierWorkspace")}
          </Link>
        </li>
        {tab && tab.href !== "/courier" ? (
          <>
            <li aria-hidden="true" className="text-muted-foreground/60">
              /
            </li>
            <li aria-current="page" className="min-w-0 truncate font-semibold tracking-[-0.01em]">
              {t(tab.labelKey)}
            </li>
          </>
        ) : null}
      </ol>
    </nav>
  );
}
