"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { useI18n } from "@/i18n/client";
import { cn } from "@/lib/utils/cn";

import { studioTabs } from "./studio-tabs";

/**
 * The desktop studio tab bar. The destinations themselves live in `studio-tabs.ts` so the More page
 * — a Server Component — can read the same list; a data export from this file would arrive there as
 * a client reference and break its render.
 */
export function StudioNav() {
  const pathname = usePathname();
  const { t } = useI18n();

  return (
    <nav aria-label={t("studio.nav")} className="hidden border-b border-border bg-surface lg:block">
      <div className="mx-auto flex w-full max-w-[1180px] flex-wrap gap-0.5 px-4 sm:px-6">
        {studioTabs.map((tab) => {
          if (tab.href === "/vendor/more") return null;
          const active = tab.active(pathname);

          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "inline-flex h-11 shrink-0 items-center border-b-2 px-3 text-xs font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none",
                active
                  ? "border-accent text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {t(tab.labelKey)}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
