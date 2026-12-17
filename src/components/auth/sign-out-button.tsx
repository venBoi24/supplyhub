"use client";

import { Loader2 } from "lucide-react";

import { SIGN_OUT_ENDPOINT, useSignOut } from "@/components/auth/use-sign-out";
import { Button, type ButtonProps } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";

/**
 * The sign-out control every page uses, in its own form.
 *
 * A form rather than a click handler, for the same reason the studio shell has always been careful
 * about this: on a slow connection or a device whose JavaScript never finished booting, an imperative
 * handler does not exist, and a sign-out button that only works after hydration is a sign-out button
 * that silently does nothing. So the markup is a real `<form method="post">` aimed at the sign-out
 * route — which answers with a 302 and no page inside it, so a browser-only device still leaves the
 * account cleanly.
 *
 * When hydration does arrive, `useSignOut` takes the submission over: the request only ends the
 * session, and the router navigates afterwards. That is the difference between a page that changes in
 * a few hundred milliseconds and one that sits unchanged for the seconds it takes the destination to
 * render — the thing that made a working logout feel broken.
 *
 * While the request is in flight the button reads as busy and cannot be pressed again. Labels come in
 * as translated strings, so this component is usable from a server component with no i18n provider of
 * its own.
 */
export interface SignOutButtonProps extends Omit<ButtonProps, "children" | "type"> {
  /** Translated control label, e.g. "Sign out". */
  label: string;
  /** Translated label shown while the request is running, e.g. "Signing out…". */
  pendingLabel: string;
  /** Translated label shown when the server could not confirm revocation. */
  errorLabel: string;
  /** Root-relative page to land on. The route refuses anything that is not this site's own path. */
  next?: string;
  /** Retire the account's other sessions as well as this one. */
  everywhere?: boolean;
  /** Leading icon, kept in the caller's hands so each surface keeps its own weight. */
  icon?: React.ReactNode;
  /** Classes for the wrapping form, for surfaces that size the row rather than the button. */
  formClassName?: string;
}

export function SignOutButton({
  label,
  pendingLabel,
  errorLabel,
  next = "/",
  everywhere = false,
  icon,
  formClassName,
  className,
  ...props
}: SignOutButtonProps) {
  const { pending, failed, submit } = useSignOut({ next, everywhere });

  return (
    <form method="post" action={SIGN_OUT_ENDPOINT} onSubmit={submit} className={cn(formClassName)}>
      <input type="hidden" name="next" value={next} />
      {everywhere ? <input type="hidden" name="everywhere" value="1" /> : null}
      <Button
        type="submit"
        disabled={pending}
        aria-busy={pending || undefined}
        aria-live={failed ? "assertive" : undefined}
        className={className}
        {...props}
      >
        {pending ? <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" /> : icon}
        {pending ? pendingLabel : failed ? errorLabel : label}
      </Button>
    </form>
  );
}
