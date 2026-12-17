"use client";

import { useRef } from "react";
import { Loader2 } from "lucide-react";

import { SIGN_OUT_ENDPOINT, useSignOut } from "@/components/auth/use-sign-out";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";

/**
 * The one reliable way to sign out from inside a dropdown menu.
 *
 * Two separate failures meet here, and both of them looked like a button that refuses to work.
 *
 * The first is the menu itself. A Radix menu item cancels the default action of the click that selects
 * it — that is how a menu item stays keyboard-operable instead of behaving like a plain button — and
 * cancelling the click of a `type="submit"` button inside a `<form>` cancels the submission with it.
 * The studio header's "Sign out" used to be exactly that shape: the menu closed, no request left the
 * browser, and the seller stayed signed in no matter how many times they tapped it. So the submission
 * is not left to the click. The item's own selection handler asks the form to submit, which is the path
 * React's form wiring actually intercepts, and it fires for a pointer tap and for Enter on a keyboard
 * alike.
 *
 * The second is what happens after the request is real. A form wired to a server action that answers
 * with a redirect shows nothing until that redirect has been rendered, which on this marketplace's
 * remote database is several seconds of an unchanged page. So the form posts to the sign-out route
 * instead — a small request that only ends the session — and the client router moves afterwards. While
 * it is in flight the item stays open and reads "Signing out…": the menu is deliberately not dismissed
 * on select, because a closed menu over an unchanged page is how a working logout is mistaken for a
 * dead one.
 *
 * The form is still a real `<form method="post">` with real inputs, so a device whose hydration never
 * arrives signs out through the browser instead of not at all.
 */
export function SignOutMenuItem({
  next = "/",
  className,
  pendingLabel,
  errorLabel,
  children,
}: {
  /** Root-relative page to land on. The route refuses anything that is not this site's own path. */
  next?: string;
  className?: string;
  /** Copy shown while the request is in flight, e.g. "Signing out…". */
  pendingLabel: string;
  /** Copy shown when the server could not confirm revocation. */
  errorLabel: string;
  children: React.ReactNode;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const { pending, failed, submit } = useSignOut({ next });

  return (
    <form ref={formRef} method="post" action={SIGN_OUT_ENDPOINT} onSubmit={submit}>
      <input type="hidden" name="next" value={next} />
      <DropdownMenuItem
        className={className}
        data-pending={pending ? "true" : undefined}
        data-failed={failed ? "true" : undefined}
        aria-disabled={pending || undefined}
        aria-live={failed ? "assertive" : undefined}
        onSelect={(event) => {
          if (pending) {
            // A second tap while the first logout is in flight must not queue another one.
            event.preventDefault();
            return;
          }
          // Keep the menu open: the answer the seller is waiting for is the page changing, and the
          // item is the only place that can say the request is already on its way.
          event.preventDefault();
          // Deliberately not `submit()`: that skips the submit event React listens for and would run
          // the browser's own navigation to the plain form action.
          formRef.current?.requestSubmit();
        }}
      >
        {pending ? <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" /> : null}
        {pending ? pendingLabel : failed ? errorLabel : children}
      </DropdownMenuItem>
    </form>
  );
}
