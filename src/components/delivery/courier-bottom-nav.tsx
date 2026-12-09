"use client";

import { usePathname } from "next/navigation";

import { courierTabsForRole, isCourierTabActive } from "@/components/delivery/courier-tabs";
import { MobileDock, MobileDockTab } from "@/components/mobile/mobile-chrome";
import { useScrollTuck } from "@/components/mobile/use-scroll-tuck";
import { useI18n } from "@/i18n/client";
import type { UserRole } from "@/generated/prisma/enums";

/**
 * The courier dock. Delivery work used to be reachable only from the tab strip under the header, which a
 * phone scrolls away, so the role had no bottom bar at all. The destinations come from the same list the
 * desktop strip renders, selected by the signed-in actor's role: a courier never receives the company's
 * drivers and vehicles, and any other role receives no bar.
 *
 * It follows the driver down the job list and clears the screen when they scroll back up to find one, on
 * the rule every dock in the app shares.
 */
export function CourierBottomNav({ role }: { role: UserRole | null }) {
  const pathname = usePathname();
  const { t } = useI18n();
  const tucked = useScrollTuck();
  const tabs = courierTabsForRole(role);

  if (tabs.length === 0) {
    return null;
  }

  return (
    <MobileDock dockName="courier" label={t("delivery.nav.aria")} tucked={tucked}>
      {tabs.map((tab) => (
        <MobileDockTab
          key={tab.href}
          href={tab.href}
          label={t(tab.labelKey)}
          icon={tab.icon}
          active={isCourierTabActive(pathname, tab)}
        />
      ))}
    </MobileDock>
  );
}
