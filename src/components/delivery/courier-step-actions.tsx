"use client";

import { ChevronLeft } from "lucide-react";

import { SubmitButton } from "@/components/forms/submit-button";
import { useT } from "@/i18n/client";

/**
 * The one place a courier step decides how it leaves. `Back` is a plain link to the previous page
 * rather than `history.back()`: the applicant may have arrived from an email or a bookmark, and a
 * saved answers page is always a better destination than whatever the browser remembers.
 */
export function CourierStepActions({
  backHref,
  submitLabel,
  pendingLabel,
  submitHidden = false,
}: {
  backHref: string | null;
  submitLabel?: string;
  pendingLabel?: string;
  /** The review page holds the submit back until every step is genuinely complete. */
  submitHidden?: boolean;
}) {
  const t = useT();

  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
      {submitHidden ? null : (
        <SubmitButton pendingLabel={pendingLabel ?? t("common.saving")} className="w-auto">
          {submitLabel ?? t("delivery.courierOnboarding.continue")}
        </SubmitButton>
      )}
      {backHref ? (
        <a
          href={backHref}
          className="inline-flex items-center gap-1 rounded text-sm text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <ChevronLeft className="size-4" aria-hidden="true" />
          {t("delivery.courierOnboarding.back")}
        </a>
      ) : null}
    </div>
  );
}
