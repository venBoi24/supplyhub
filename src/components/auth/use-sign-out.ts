"use client";

import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";

/** The single endpoint that ends a session; see `src/app/api/auth/sign-out/route.ts`. */
export const SIGN_OUT_ENDPOINT = "/api/auth/sign-out";

export type SignOutOptions = {
  /** Root-relative page to land on after the session is gone. Defaults to the public home page. */
  next?: string;
  /** Retire every other device too, not just this one. */
  everywhere?: boolean;
};

/**
 * Signs the account out and moves the page, without waiting for a document to be rendered.
 *
 * The reason this exists as a hook rather than a form action is timing. A server action that redirects
 * answers the click with the rendered destination, so on this marketplace's remote database the seller
 * sees nothing at all for five to eight seconds and reasonably concludes the button is broken. Here the
 * request only deletes the cookie — `redirect: "manual"` means the browser is never asked to fetch the
 * 302's target — and the router then navigates, which is the same path a normal in-app link takes.
 *
 * The `pending` flag is the other half of the fix. A control that stays visibly busy turns a slow
 * destination into obvious progress, and the `busy` ref means a second or third tap cannot queue a
 * second logout behind the first.
 *
 * Failure re-arms the control instead of pretending: if the network or the guard said no, the session
 * is still live and the user must be able to try again.
 */
export function useSignOut({ next = "/", everywhere = false }: SignOutOptions = {}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const busy = useRef(false);

  const submit = useCallback(
    (event?: { preventDefault: () => void }) => {
      event?.preventDefault();

      if (busy.current) return;
      busy.current = true;
      setPending(true);

      void (async () => {
        try {
          const response = await fetch(SIGN_OUT_ENDPOINT, {
            method: "POST",
            credentials: "same-origin",
            cache: "no-store",
            redirect: "manual",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({ next, everywhere: everywhere ? "1" : "0" }),
          });

          // An opaqueredirect is the 302 this endpoint answers with, and the only shape that proves the
          // server took the session. Anything the guard refused (403, 405) leaves the session alone.
          if (response.type === "opaqueredirect" || response.ok) {
            router.replace(next);
            return;
          }
        } catch {
          // Offline, aborted, or the dev server restarted mid-click. The logout itself is idempotent,
          // so the honest reply is to hand the button back.
        }

        busy.current = false;
        setPending(false);
      })();
    },
    [everywhere, next, router],
  );

  return { pending, submit };
}
