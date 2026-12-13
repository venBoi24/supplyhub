"use client";

import { useEffect } from "react";

/**
 * Keeps the QR handoff token out of the phone's browser history.
 *
 * A phone that walked away from a desktop QR arrives at an auth page whose `?next=` still names the
 * handoff URL, token included. The server render needs that value once — it travels into the form as
 * a hidden field — but a history entry that outlives the form would keep a still-live token readable
 * on the device for the rest of its ten minutes, past sign-in and past redemption. So once the page
 * has painted, this replaces the current entry with the same URL minus `next`. Only a handoff-carrying
 * value is dropped: every other return path (checkout, studio, admin) is left in the URL untouched,
 * and the scrub is invisible when there is no token to hide.
 */
export function ScrubHandoffNext() {
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      const next = url.searchParams.get("next");
      if (!next) return;
      // The stored value is percent-encoded once more inside `next`, so both shapes count.
      if (!next.includes("handoff=") && !next.includes("handoff%3D")) return;
      url.searchParams.delete("next");
      window.history.replaceState(null, "", url.toString());
    } catch {
      // No history API, or a URL the browser will not touch: the entry stays as the server wrote it.
    }
  }, []);

  return null;
}
