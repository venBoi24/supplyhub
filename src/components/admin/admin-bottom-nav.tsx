"use client";

import { LayoutDashboard, MoreHorizontal, ShoppingCart, Store, Users } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { ADMIN_NAV_GLASS, ADMIN_NAV_GLASS_HIGHLIGHT } from "@/components/admin/admin-sidebar";
import { AdminNavDrawer } from "@/components/admin/admin-top-nav";
import { useScrollChromeHidden } from "@/components/admin/use-scroll-chrome";
import { useI18n } from "@/i18n/client";
import { cn } from "@/lib/utils/cn";

const tabs = [
  {
    href: "/admin",
    labelKey: "admin.dashboard",
    icon: LayoutDashboard,
    active: (p: string) => p === "/admin",
  },
  {
    href: "/admin/vendors",
    labelKey: "admin.vendors",
    icon: Store,
    active: (p: string) => p.startsWith("/admin/vendors"),
  },
  {
    href: "/admin/users",
    labelKey: "admin.users",
    icon: Users,
    active: (p: string) => p.startsWith("/admin/users"),
  },
  {
    href: "/admin/orders",
    labelKey: "admin.orders",
    icon: ShoppingCart,
    active: (p: string) => p.startsWith("/admin/orders"),
  },
] as const;

/** One cell per tab, plus More — the denominator the indicator's width and travel are cut from. */
const CELL_COUNT = tabs.length + 1;

/**
 * Which cell the pill sits behind: one of the four destinations, or More, because everything else in
 * the studio is reached through More. It can only ever answer with a cell that exists, so the pill is
 * never left pointing at nothing.
 */
function activeCell(pathname: string) {
  const index = tabs.findIndex((tab) => tab.active(pathname));
  return index >= 0 ? index : tabs.length;
}

/**
 * The mobile admin dock: four destinations and a More cell, floating clear of the screen edge in the
 * same glass as the desktop rail and the top bar.
 *
 * Only the cell you are standing in shows its name. The others stay icons, which is what keeps five
 * destinations readable at 320px — the widest phone this has to fit is also the narrowest, and five
 * labels there is five truncated words. The label is taken out of the flow (`absolute`, centred on the
 * icon) so that revealing it cannot push its neighbours sideways: the bar has no layout jump in it,
 * because nothing about the layout changes when the selection does.
 *
 * The pill behind the active icon is one element that slides, not five that fade. It works without
 * measuring anything: the cells are equal flex children with no gap between them, so a cell is exactly
 * `1/5` of the row and the pill is the same width, and travelling by whole pill widths lands on a cell
 * centre by arithmetic rather than by luck. The index arrives as a custom property, which is also what
 * makes it testable — and `[dir="rtl"]` reverses the travel, because Arabic lays the same cells out
 * from the right edge.
 *
 * More is a button, not a page: it opens the existing glass sheet with every destination, including
 * View Marketplace. The cell reads as active whenever the administrator is standing in one of those
 * sections, so the bar still says where they are.
 *
 * The `nav` is the only fixed element here, and it carries no transform of its own — the rise is an
 * animation on the panel inside it, and the capsule's slide is on the capsule. A transform on the
 * fixed box is what would make a bar ride the scroll instead of staying nailed to the bottom edge, so
 * the pinned layer and the moving decoration are deliberately kept apart. `bottom` adds the device's
 * own safe-area inset to the 12px gap, and the layout reserves the same distance plus the bar height
 * under the page content.
 *
 * Scrolled away from the top, the dock drops out of the viewport with the top bar rather than staying
 * behind while the header gets out of the way — one bar floating in the middle of a cleared screen
 * reads as a bug and covers the row it was hiding. The move is on the panel, in `translate`, and the
 * rise that brought it is on `transform`, so the entrance animation and the scroll behaviour never
 * cancel each other. It comes back at the top and nowhere else: an upward flick mid-page is a reader
 * going somewhere, not a request for chrome.
 */
export function AdminBottomNav() {
  const pathname = usePathname();
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const chromeHidden = useScrollChromeHidden();
  const selected = activeCell(pathname);

  return (
    <nav
      aria-label={t("admin.nav")}
      data-chrome={chromeHidden ? "hidden" : undefined}
      className="admin-bottom-chrome fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-40 lg:hidden"
    >
      <div
        // The panel carries no horizontal padding on purpose: the cells have to divide the full width
        // exactly, and the capsule inside the pill is what leaves the breathing room at the ends.
        // The index is the only thing the CSS needs to know about the selection.
        style={{ ["--admin-dock-index" as string]: selected }}
        className="admin-chrome-panel admin-bar-in relative mx-auto flex h-[4.5rem] w-full max-w-[30rem] items-center rounded-[24px]"
      >
        {/* Decoration only, exactly as in the top bar: painted behind the cells, never around them,
            with the highlight as a layer inside the surface so the panel keeps its own radius and the
            soft shadow that lifts it off the page. */}
        <span
          aria-hidden="true"
          className={cn("pointer-events-none absolute inset-0 -z-10", ADMIN_NAV_GLASS)}
        >
          <span className={ADMIN_NAV_GLASS_HIGHLIGHT} />
        </span>

        {/* The travelling pill. It is positioned rather than in flow so it never takes a cell's slot,
            and it sits between the glass (below) and the icons (above, on `z-10`) so the capsule reads
            as a background the icon rests on instead of a sticker laid over it. */}
        <span
          aria-hidden="true"
          className="admin-dock-band pointer-events-none absolute inset-0 flex items-center"
        >
          <span
            // One cell wide, and a cell is one fifth of the row because the cells are equal flex
            // children with nothing between them. Travel is expressed in pill widths, so the two
            // numbers cannot disagree.
            style={{ width: `${100 / CELL_COUNT}%` }}
            className="admin-dock-indicator h-7"
          >
            <span className="mx-1 block h-full rounded-full bg-accent-soft shadow-[inset_0_0_0_1px_rgb(249_115_22/0.22)]" />
          </span>
        </span>

        {tabs.map((tab, index) => {
          const active = selected === index;

          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative z-10 flex h-11 min-w-0 flex-1 items-center justify-center rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none",
                active ? "text-accent" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <tab.icon className="size-5" aria-hidden="true" />
              {/* Out of the flow, so revealing it moves nothing. It stays in the accessibility tree
                  while invisible, which is what gives the inactive icons their names. */}
              <span
                className="admin-dock-label absolute inset-x-0 top-[calc(50%+20px)] truncate px-0.5 text-center text-[0.625rem] leading-none font-semibold tracking-[0.01em]"
                data-active={active}
              >
                {t(tab.labelKey)}
              </span>
            </Link>
          );
        })}

        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={open}
          className={cn(
            "relative z-10 flex h-11 min-w-0 flex-1 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none",
            selected === tabs.length && "text-accent",
          )}
        >
          <MoreHorizontal className="size-5" aria-hidden="true" />
          <span
            className="admin-dock-label absolute inset-x-0 top-[calc(50%+20px)] truncate px-0.5 text-center text-[0.625rem] leading-none font-semibold tracking-[0.01em]"
            data-active={selected === tabs.length}
          >
            {t("admin.more")}
          </span>
        </button>
      </div>

      <AdminNavDrawer open={open} onOpenChange={setOpen} />
    </nav>
  );
}
