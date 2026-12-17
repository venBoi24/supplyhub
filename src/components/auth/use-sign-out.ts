"use client";

import { useCallback, useRef, useState } from "react";

import { navigateDocument } from "@/components/auth/navigate-document";
import { publishSessionBroadcast, requestSignOut } from "@/features/auth/session-client";

/** The single endpoint that ends a session; see `src/app/api/auth/sign-out/route.ts`. */
export { SIGN_OUT_ENDPOINT } from "@/features/auth/session-client";

export type SignOutOptions = {
  /** Root-relative page to land on after the session is gone. Defaults to the public home page. */
  next?: string;
  /** Retire every other device too, not just this one. */
  everywhere?: boolean;
};

/**
 * Signs the account out through the server route and then replaces the whole document.
 *
 * The server route revokes the database session row before it answers JSON `{ ok: true, redirectTo }`.
 * Anything else — a network failure, an opaque response, a 503 when revocation could not be recorded —
 * leaves the session live and re-arms the control with an error, never a fake success. On success the
 * document navigation clears the Router Cache and all client auth state, while other tabs are told
 * to reload through the auth BroadcastChannel.
 */
export function useSignOut({ next = "/", everywhere = false }: SignOutOptions = {}) {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);

  const submit = useCallback(
    (event?: { preventDefault: () => void }) => {
      event?.preventDefault();

      if (busy.current) return;
      busy.current = true;
      setPending(true);
      setFailed(false);

      void (async () => {
        const outcome = await requestSignOut({ next, everywhere });
        if (outcome.ok) {
          publishSessionBroadcast({ type: "signed-out" });
          navigateDocument(outcome.redirectTo);
          return;
        }

        busy.current = false;
        setPending(false);
        setFailed(true);
      })();
    },
    [everywhere, next],
  );

  return { pending, failed, submit };
}
