"use client";

import { useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";

import {
  CHROME_SHOWN,
  decideChromeScroll,
  syncChromeScroll,
  type ChromeScrollState,
} from "@/features/admin/scroll-chrome";

/**
 * The one place in the admin that watches the page scroll.
 *
 * Both bars are fixed layers below `lg`, so each of them would otherwise keep its own scroll listener,
 * its own idea of the last offset and its own idea of when the chrome left. The store is shared instead:
 * one listener, one sampled position, and `useSyncExternalStore` so a component is only re-rendered when
 * the boolean it reads actually flips — a frame in which the page moved two pixels costs nothing.
 *
 * Samples are taken on an animation frame at most, never inside the scroll event itself, because a
 * handler that reads `scrollY` on every event is how a scroll becomes a fight with the compositor. The
 * listener is `passive`, so it can never delay the scroll it is watching, and it is removed with the
 * frame it scheduled as soon as the last subscriber is gone.
 */

/** The chrome is pinned, and so this question is even asked, only below `lg`. */
const MOBILE_CHROME_QUERY = "(width < 64rem)";

const listeners = new Set<() => void>();

let state: ChromeScrollState = CHROME_SHOWN;
let previousY = 0;
let frame = 0;
/** Whether the scroll listener is on the page right now. */
let watching = false;
/** Whether the viewport is one the chrome is pinned in. */
let mobile = true;
let media: MediaQueryList | null = null;

function notify() {
  for (const listener of [...listeners]) listener();
}

function read() {
  frame = 0;
  if (!watching) return;

  const y = Math.max(0, window.scrollY);
  if (y === previousY) return;

  const next = decideChromeScroll(state, { y, previousY });
  previousY = y;
  if (next === state) return;

  state = next;
  notify();
}

function onScroll() {
  if (frame) return;
  frame = requestAnimationFrame(read);
}

function start() {
  if (watching) return;
  watching = true;
  previousY = Math.max(0, window.scrollY);
  state = syncChromeScroll(previousY);
  window.addEventListener("scroll", onScroll, { passive: true });
}

function stop() {
  if (!watching) return;
  watching = false;
  window.removeEventListener("scroll", onScroll);
  if (frame) {
    cancelAnimationFrame(frame);
    frame = 0;
  }
}

function onMediaChange(event: MediaQueryListEvent) {
  mobile = event.matches;
  if (mobile) start();
  else stop();
  notify();
}

function subscribe(onStoreChange: () => void): () => void {
  listeners.add(onStoreChange);

  if (listeners.size === 1) {
    media = window.matchMedia?.(MOBILE_CHROME_QUERY) ?? null;
    mobile = media?.matches ?? true;
    media?.addEventListener("change", onMediaChange);
    if (mobile) start();
    else stop();
  }

  return () => {
    listeners.delete(onStoreChange);
    if (listeners.size > 0) return;

    media?.removeEventListener("change", onMediaChange);
    media = null;
    stop();
  };
}

function getSnapshot(): boolean {
  return mobile && state.hidden;
}

function getServerSnapshot(): boolean {
  return false;
}

/**
 * Whether the pinned admin chrome is currently stepped aside, on a phone or a tablet preview.
 *
 * Always `false` at `lg` and above: the desktop header is sticky, the rail is a column of its own, and
 * neither has anything to get out of the way.
 */
export function useScrollChromeHidden(): boolean {
  const hidden = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const pathname = usePathname();

  // Arriving at a destination puts the page back at the top, and a new page is not obliged to announce
  // that as a scroll event before the bars are allowed back. Re-read the offset instead of keeping the
  // answer the previous page left behind.
  useEffect(() => {
    if (!watching) return;

    const y = Math.max(0, window.scrollY);
    previousY = y;

    const next = syncChromeScroll(y);
    if (next.hidden === state.hidden) return;

    state = next;
    notify();
  }, [pathname]);

  return hidden;
}
