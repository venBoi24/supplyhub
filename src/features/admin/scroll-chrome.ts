/**
 * When the mobile admin chrome steps out of the way.
 *
 * Below `lg` both ends of the admin chrome are pinned to the viewport, so on a phone they spend close
 * to a quarter of the screen around a page whose whole job is the list between them. The rule that
 * decides when they leave is kept here — free of the window, the clock and React — so the awkward
 * parts are provable instead of merely plausible, exactly like `decideWatchTick()` is for the capture
 * watch. `src/components/admin/use-scroll-chrome.ts` is the only thing that feeds it.
 *
 * The rule is deliberately asymmetric: leaving the top hides the chrome, returning to the top brings it
 * back, and nothing in between does either. A bar that slid in on every upward thumb correction would
 * cover the row the administrator was scrolling toward, which is the one thing a pinned bar must not do.
 */

/** How near the top counts as being there. The chrome is always shown at or below this offset. */
export const CHROME_TOP_PX = 16;

/**
 * Downward travel that has to be banked before the chrome leaves. Small enough to feel immediate on a
 * real swipe, large enough that a rubber-band settle or a two-pixel bounce at the top changes nothing.
 */
export const CHROME_MIN_DOWN_PX = 8;

export interface ChromeScrollState {
  /** Whether the chrome is currently stepped aside. */
  hidden: boolean;
  /** Downward travel banked since the chrome was last showing. */
  downward: number;
}

export const CHROME_SHOWN: ChromeScrollState = { hidden: false, downward: 0 };

export interface ChromeScrollSample {
  /** The page offset now, in pixels. */
  y: number;
  /** The offset the store read on the previous sample. */
  previousY: number;
}

export function scrollDirection(y: number, previousY: number): "up" | "down" | "still" {
  if (y > previousY) return "down";
  if (y < previousY) return "up";
  return "still";
}

/**
 * One step of the machine.
 *
 * The bank is emptied by any upward move, so what hides the chrome is a run of deliberate downward
 * travel rather than one noisy frame. Once it is hidden, direction stops mattering: only the top
 * reveals it again, which is why an upward scroll never reveals a bar mid-page.
 */
export function decideChromeScroll(
  state: ChromeScrollState,
  { y, previousY }: ChromeScrollSample,
): ChromeScrollState {
  if (y <= CHROME_TOP_PX) return CHROME_SHOWN;

  if (state.hidden) return state;

  const delta = y - previousY;
  const downward = delta > 0 ? state.downward + delta : 0;

  return downward >= CHROME_MIN_DOWN_PX
    ? { hidden: true, downward: 0 }
    : { hidden: false, downward };
}

/**
 * The state a page starts in, before anybody has scrolled in this view: offset alone decides.
 *
 * This is what a restored or re-entered page is measured against, and why navigation is not allowed to
 * leave the chrome stepped aside — the destination begins at the top, and at the top the chrome shows.
 */
export function syncChromeScroll(y: number): ChromeScrollState {
  return y <= CHROME_TOP_PX ? CHROME_SHOWN : { hidden: true, downward: 0 };
}
