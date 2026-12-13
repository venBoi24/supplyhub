"use client";

import { useEffect } from "react";

import type { VerificationHandoffState } from "@/features/vendors/verification";

/**
 * Takes a spent handoff token out of the address bar without navigating anywhere.
 *
 * By the time this mounts, the server has already consumed the code and rendered the answer. What is
 * left in the URL is a string that looks like a live invitation: bookmarked, shared, or read over a
 * shoulder, it advertises a seller's handoff address. Clearing it used to be a redirect, which cost a
 * second full server render on the slowest device in the flow — the phone that just walked away from
 * the desk to take a single photo. `replaceState` costs no request and leaves the outcome word, so a
 * later refresh re-reads the banner instead of trying to spend the same token a second time.
 *
 * The address it writes is the page it is standing on, because a capture step is now its own route:
 * a cleaner that rewrote every outcome onto one fixed path would bounce the seller off the entry
 * redirect and land them back here a request later.
 *
 * Nothing here decides state. It edits the address a human may copy; the page behind it is still
 * rebuilt from the seller's own rows on every request.
 */
export function ClearHandoffParam({ state }: { state: VerificationHandoffState }) {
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
