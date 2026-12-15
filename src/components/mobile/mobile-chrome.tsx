import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";

import { cn } from "@/lib/utils/cn";

/**
 * The one mobile chrome language in SupplyHub.
 *
 * Every role — buyer, buyer account, seller, courier, administrator — paints its mobile bars with these
 * classes, so a phone shows one system rather than five opinions of it: the brand navy at 80%, 22px of
 * corner, a hairline of light at the edge, one soft shadow that lifts the panel off the page, and a
 * restrained blur behind it. `mobile-chrome-panel` is the marker that flips the ink inside the panel
 * (see `globals.css`), which is why no control here has to know it is standing on navy.
 *
 * The desktop reset is a separate constant because every role returns to a different desktop row: the
 * storefront goes back to its sticky bordered bar, the studio and the courier desk to their bordered
 * rows, and the admin rail keeps its own glass. A role composes the two with `cn()`.
 */
export const MOBILE_PANEL = cn(
  "mobile-chrome-panel rounded-[22px] border border-primary-foreground/15",
  "bg-primary/80 backdrop-blur-md shadow-[0_16px_40px_-20px_rgb(6_10_20/0.5)]",
);

/**
 * Switches every decoration above back off at `lg`, where each role's own desktop row resumes. Padding is
 * deliberately not in either constant: a role's inner padding belongs to that role's row, and the
 * storefront, the studio and the admin bar do not agree on what it is.
 */
export const MOBILE_PANEL_DESKTOP_RESET = cn(
  "lg:rounded-none lg:border-0 lg:bg-transparent lg:shadow-none lg:backdrop-blur-none",
);

/** The air a floating top bar keeps from the screen edges, and the desktop row's return to zero. */
export const MOBILE_TOP_INSET = "px-3 pt-3 pb-3 lg:p-0";

/** Light enters the top edge, so the panel reads as glass rather than as paint. */
export const MOBILE_PANEL_HIGHLIGHT =
  "pointer-events-none absolute inset-0 rounded-[inherit] bg-[linear-gradient(152deg,rgb(255_255_255/0.14),rgb(255_255_255/0.05)_28%,transparent_58%)] shadow-[inset_0_1px_0_rgb(255_255_255/0.12)]";

/**
 * The pinned bottom bar: 12px clear of the sides, 12px plus the device's own home indicator clear of the
 * bottom edge, and never in the page's flow, so it stays put while the content scrolls under it.
 * `lg:hidden` is the whole responsive story — the desktop rows are tab bars and rails, not docks.
 * The row stretches its children so every cell is the full 4.5rem tall, which puts the touch target
 * well over 44px even at 320px; a cell centres its own content.
 *
 * `tucked` is the scroll-aware reveal, and it is opt-in by type: a dock that does not pass it renders the
 * same markup as before, with no transition and no transform to inherit. Passing it slides the panel below
 * the bottom edge. The distance is the panel's own height *plus* the gap it keeps off the bottom, because
 * `100%` alone would leave that gap of navy still sitting on screen.
 *
 * The motion belongs to the panel, never to the pinned box. A `fixed` element that carries a transform
 * becomes the backdrop root of everything inside it, so blurring the panel while the `nav` is transformed
 * would frost the inside of an empty box instead of the page — and a bar that rides the scroll is how a
 * pinned layer stops being pinned. `pointer-events-none` on the box is what makes a hidden bar harmless
 * to the content behind it, and `inert` takes it out of the tab order while it is away.
 */
export function MobileDock({
  label,
  children,
  className,
  style,
  dockName,
  tucked,
  hideWhenPrinting,
}: {
  label: string;
  children: ReactNode;
  /** Extra classes for the panel itself, for a dock that lays its cells out differently. */
  className?: string;
  style?: CSSProperties;
  /** Marks which role's bar this is, for the responsive screenshots and CSS hooks. */
  dockName?: string;
  /** Slide the bar away below the viewport. Only a dock that answers this question animates. */
  tucked?: boolean;
  /**
   * Withdraw the bar from a printed page. A `fixed` element is painted onto the first sheet by some
   * browsers, which would put a navy dock across a seller's printed receipt; a dock that only ever
   * exists to be tapped has no business being on paper.
   */
  hideWhenPrinting?: boolean;
}) {
  return (
    <nav
      data-mobile-dock={dockName}
      data-print-hide={hideWhenPrinting ? "true" : undefined}
      aria-label={label}
      inert={tucked ? true : undefined}
      className={cn(
        "fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-40 lg:hidden",
        tucked && "pointer-events-none",
      )}
    >
      <div
        style={style}
        className={cn(
          MOBILE_PANEL,
          "relative mx-auto flex h-[4.5rem] w-full max-w-[30rem] items-stretch px-2",
          typeof tucked === "boolean" && [
            "transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
            "motion-reduce:translate-y-0 motion-reduce:transition-none",
          ],
          tucked && "translate-y-[calc(100%+0.75rem+env(safe-area-inset-bottom))]",
          className,
        )}
      >
        {children}
      </div>
    </nav>
  );
}

/** One cell of the dock: an equal flex child, comfortably taller than 44px, and focus-visible. */
export const MOBILE_DOCK_CELL =
  "group flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none";

export function MobileDockTab({
  href,
  label,
  icon: Icon,
  active,
  badge = 0,
}: {
  href: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
  badge?: number;
}) {
  return (
    <Link href={href} aria-current={active ? "page" : undefined} className={MOBILE_DOCK_CELL}>
      <DockGlyph icon={Icon} active={active} badge={badge} />
      <DockLabel label={label} active={active} />
    </Link>
  );
}

/** The icon, its selection pill and the unread/count badge, shared by every dock in the app. */
export function DockGlyph({
  icon: Icon,
  active,
  badge = 0,
}: {
  icon: LucideIcon;
  active: boolean;
  badge?: number;
}) {
  return (
    <span
      className={cn(
        "relative grid h-7 w-12 place-items-center rounded-full transition-colors",
        active
          ? "bg-accent-soft text-accent"
          : "text-muted-foreground group-hover:bg-surface-muted group-hover:text-foreground",
      )}
    >
      <Icon className="size-5" aria-hidden="true" />
      {badge > 0 ? (
        <span
          aria-hidden="true"
          className="absolute -top-1 right-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-accent px-1 font-mono text-[0.5625rem] leading-none text-accent-foreground"
        >
          {badge > 99 ? "99+" : badge}
        </span>
      ) : null}
    </span>
  );
}

/** The caption under the icon. Orange when it is the cell you are standing in. */
export function DockLabel({ label, active }: { label: string; active: boolean }) {
  return (
    <span
      className={cn(
        "w-full truncate px-1 text-center text-[0.625rem] leading-none tracking-[0.01em]",
        active ? "font-semibold text-accent" : "font-medium text-muted-foreground",
      )}
    >
      {label}
    </span>
  );
}
