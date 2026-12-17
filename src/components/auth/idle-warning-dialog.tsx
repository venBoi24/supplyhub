"use client";

import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useT } from "@/i18n/client";

export type IdleWarningError = "continue" | "signout" | null;

export function IdleWarningDialog({
  open,
  expired,
  secondsLeft,
  continuing,
  signingOut,
  error,
  onContinue,
  onSignOut,
}: {
  open: boolean;
  expired: boolean;
  secondsLeft: number;
  continuing: boolean;
  signingOut: boolean;
  error: IdleWarningError;
  onContinue: () => void;
  onSignOut: () => void;
}) {
  const t = useT();
  const busy = continuing || signingOut;

  return (
    <Dialog open={open}>
      <DialogContent
        role="alertdialog"
        hideClose
        data-expired={expired ? "true" : undefined}
        onEscapeKeyDown={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}
        onPointerDownOutside={(event) => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>
            {expired ? t("session.expiredTitle") : t("session.warningTitle")}
          </DialogTitle>
          <DialogDescription aria-live="polite">
            {expired
              ? t("session.expiredBody")
              : t("session.warningBody", { seconds: Math.max(0, secondsLeft) })}
          </DialogDescription>
        </DialogHeader>

        {error ? (
          <p role="alert" className="mt-4 text-sm font-medium text-danger">
            {error === "continue" ? t("session.continueError") : t("session.signOutError")}
          </p>
        ) : null}

        <DialogFooter>
          {!expired ? (
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              aria-busy={continuing || undefined}
              onClick={onContinue}
            >
              {continuing ? (
                <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" />
              ) : null}
              {continuing ? t("session.continuing") : t("session.continue")}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="primary"
            disabled={busy}
            aria-busy={signingOut || undefined}
            onClick={onSignOut}
          >
            {signingOut ? (
              <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" />
            ) : null}
            {signingOut ? t("session.signingOut") : t("session.signOut")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
