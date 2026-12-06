import { ArrowUpRight } from "lucide-react";
import Link from "next/link";

import { StudioPanel } from "@/components/vendor/studio-panel";
import { studioTabs } from "@/components/vendor/studio-tabs";
import { getServerI18n } from "@/i18n/server";

/**
 * Shortcuts to the studio's own destinations.
 *
 * The list is read from `studioTabs`, the same array that draws the desktop tab bar, the mobile
 * bottom bar and the More page. A destination therefore cannot appear on the dashboard before it
 * has navigation, or stay on the dashboard after it has been removed. Overview is the page these
 * links sit on, and More is the overflow for the tabs that do not fit a thumb — neither is a
 * destination of its own.
 */
export async function StudioQuickLinks() {
  const { t } = await getServerI18n();
  const links = studioTabs.filter((tab) => tab.href !== "/vendor" && tab.href !== "/vendor/more");

  return (
    <StudioPanel
      id="studio-links-heading"
      eyebrow={t("studio.quickLinksEyebrow")}
      title={t("studio.quickLinks")}
      bodyClassName="p-2.5"
    >
      <ul className="grid grid-cols-2 gap-1.5">
        {links.map((tab) => {
          const Icon = tab.icon;

          return (
            <li key={tab.href}>
              <Link
                href={tab.href}
                className="flex h-full min-w-0 items-center gap-2 rounded-lg border border-border bg-background px-2.5 py-2.5 transition-colors hover:border-border-strong hover:bg-surface-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none"
              >
                <span
                  aria-hidden="true"
                  className="grid size-7 shrink-0 place-items-center rounded-md bg-surface-muted text-muted-foreground"
                >
                  <Icon className="size-3.5" />
                </span>
                <span className="min-w-0 flex-1 truncate text-[0.8125rem] leading-5 font-medium">
                  {t(tab.labelKey)}
                </span>
                <ArrowUpRight
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-muted-foreground/70"
                />
              </Link>
            </li>
          );
        })}
      </ul>
    </StudioPanel>
  );
}
