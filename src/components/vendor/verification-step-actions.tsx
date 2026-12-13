"use client";

import { ChevronLeft } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";

/**
 * The only two ways off a capture page.
 *
 * Both are real links, which is the point: `Back` is a plain `<a>` rather than `history.back()`
 * because a seller who arrived from a scanned QR code or a bookmark has no useful browser history to
 * fall through, and the previous capture page always has their saved photo on it. `Continue` is a
 * link too, and it is *not rendered as one* until this page's mandatory captures are on file — the
 * same rule `requireVerificationStepAccess()` enforces from the stored rows, so the button and the
 * server cannot disagree about who is allowed to move forward.
 */
export function VerificationStepActions({
  backHref,
  nextHref,
  complete,
  isLastCapture,
}: {
  backHref: string | null;
  nextHref: string;
  complete: boolean;
  isLastCapture: boolean;
}) {
  const t = useT();
  const label = t(
    isLastCapture ? "studio.onboarding.reviewCaptures" : "studio.onboarding.continue",
  );

  return (
    <div className="mt-1 flex flex-wrap items-center gap-2 border-t border-border pt-4">
      {backHref ? (
        <Button asChild size="md" variant="secondary">
          <a href={backHref}>
            <ChevronLeft className="size-4" aria-hidden="true" />
            {t("studio.onboarding.back")}
          </a>
        </Button>
      ) : null}

      {complete ? (
        <Button asChild size="md" className="ms-auto w-full sm:w-auto">
          <a href={nextHref}>{label}</a>
        </Button>
      ) : (
        <Button
          type="button"
          size="md"
          disabled
          aria-disabled="true"
          className="ms-auto w-full sm:w-auto"
        >
          {label}
        </Button>
      )}
    </div>
  );
}
