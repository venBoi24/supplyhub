"use client";

import { usePathname } from "next/navigation";

import { MobileDock, MobileDockTab } from "@/components/mobile/mobile-chrome";
import { useScrollTuck } from "@/components/mobile/use-scroll-tuck";
import { isStudioTabActive, studioDockTabs } from "@/components/vendor/studio-tabs";
import { useI18n } from "@/i18n/client";

/**
 * The seller dock: Home, Products, Orders, Deliveries, and a More cell that carries the rest.
 *
 * Deliveries earns a cell because a seller's day is paced by pickups — what is waiting, who is coming, what
 * went wrong — while Earnings, My Drivers, Sales Receipts and Settings are read less often and reach the
 * seller from the More page. Both bars read one table, so a destination cannot appear in one and be missing
 * from the other.
 *
 * Painted with the shared dock, so it is the same floating panel the buyer, courier and admin bars are, and
 * it stays `lg:hidden` so it appears at the widths a phone preview actually renders at. Below `lg` it answers
 * to the scroll on the rule every dock follows: back while the seller works down a list, away when they turn
 * around to look for something, always there at the top of a page.
 */
export function StudioBottomNav() {
  const pathname = usePathname();
  const { t } = useI18n();
  const tucked = useScrollTuck();

  return (
    <MobileDock dockName="studio" label={t("studio.nav.aria")} tucked={tucked} hideWhenPrinting>
      {studioDockTabs.map((tab) => (
        <MobileDockTab
          key={tab.href}
          href={tab.href}
          label={t(tab.labelKey)}
          icon={tab.icon}
          active={isStudioTabActive(pathname, tab)}
        />
      ))}
    </MobileDock>
  );
}
