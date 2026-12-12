"use client";

import { useEffect } from "react";

/**
 * Same contract as the seller's cleaner: the token was already spent by this render, and what
 * remains in the address bar is a live-looking invitation. `replaceState` costs no request — a
 * redirect would be a second full render on the phone that just walked away from its desk.
 */
export function ClearCourierHandoffParam({ state }: { state: string }) {
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("handoff")) return;

    url.searchParams.delete("handoff");
    url.searchParams.set("handoffState", state);
    window.history.replaceState(
      window.history.state,
      "",
      `${url.pathname}?${url.searchParams.toString()}`,
    );
  }, [state]);

  return null;
}
