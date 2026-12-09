"use client";

import { usePathname } from "next/navigation";

import { MobileDock, MobileDockTab } from "@/components/mobile/mobile-chrome";
import { useScrollTuck } from "@/components/mobile/use-scroll-tuck";
import { studioMobileTabs } from "@/components/vendor/studio-tabs";
import { useI18n } from "@/i18n/client";

// Seller-only mobile bottom bar. Four destinations a seller actually uses plus a More cell,
// painted with the shared dock so it is the same floating panel the buyer, courier and admin
// bars are, and staying `lg:hidden` so it appears at the widths a phone preview actually renders at.
// Below `lg` it answers to the scroll, on the same rule every other dock in the app follows: it is back
// while the seller works down the list, out of the way when they scroll up to look for something, and
// always there at the top of the page.
export function StudioBottomNav() {
  const pathname = usePathname();
  const { t } = useI18n();
  const tucked = useScrollTuck();

  return (
    <MobileDock dockName="studio" label={t("studio.nav")} tucked={tucked}>
      {studioMobileTabs.map((tab) => (
        <MobileDockTab
          key={tab.href}
          href={tab.href}
          label={t(tab.labelKey)}
          icon={tab.icon}
          active={tab.active(pathname)}
        />
      ))}
    </MobileDock>
  );
}
