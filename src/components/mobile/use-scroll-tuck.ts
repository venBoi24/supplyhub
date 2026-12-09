"use client";

import { useEffect, useState } from "react";

/** The band at the start of a page, where a bar always lives whatever the finger did last. */
const TOP_ZONE = 24;

/**
 * A move smaller than this is jitter, not intent: a phone's rubber-band overscroll, a trackpad's last
 * pixel, a keyboard nudge. Reading it would flip the bar back and forth on the same screen.
 */
const FLICKER_PX = 8;

/**
 * Whether a mobile bottom bar should be tucked out of the way right now. Shared by every dock, so the
 * marketplace, the buyer's account, the studio, the courier desk and the admin bar all answer to the page
 * the same way rather than each keeping its own opinion of when to get out of the way.
 *
 * The bar follows the direction you last moved. Going deeper into the page brings it back and it stays
 * there while you work down the list; turning around and going back up gives the screen to the content,
 * and it stays gone until the direction reverses again — because scrolling up is how you look for
 * something, and a bar that slides in while you look is in the way of what you are looking at. The top of
 * a page is the one exception: whatever the way in, the bar is there.
 *
 * The answer is one boolean, so a dock only re-renders when it changes — React bails out on an identical
 * value. Reads are folded into one animation frame, and a frame already pending swallows the rest, so a
 * 120Hz scroll never runs the arithmetic 120 times. Every layout this serves scrolls the document itself
 * (`min-h-dvh` wrappers, no nested scroll box), which is why the window is the thing to listen to.
 */
export function useScrollTuck() {
  const [tucked, setTucked] = useState(false);

  useEffect(() => {
    // With motion reduced the bar simply stays where it is: a bar that arrives by itself is the thing
    // this preference asks not to happen, and it would be worse than the screen it wins back.
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    // The same query the chrome is written against, so a bar and its stylesheet cannot drift apart on
    // where a phone stops being one. Above `lg` the dock is not on screen, so nothing is decided for it.
    const phone = window.matchMedia("(width < 64rem)");

    let frame = 0;
    let last = window.scrollY;

    const read = () => {
      frame = 0;
      const y = window.scrollY;

      if (!phone.matches) {
        last = y;
        setTucked(false);
        return;
      }

      const delta = y - last;
      if (Math.abs(delta) < FLICKER_PX) return;

      // A page too short to scroll never reports a direction, so it keeps its bar without a special case.
      setTucked(delta < 0 && y > TOP_ZONE);
      last = y;
    };

    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };

    last = window.scrollY;
    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, []);

  return tucked;
}
