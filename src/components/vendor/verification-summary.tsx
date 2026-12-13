"use client";

import { ShieldCheck } from "lucide-react";
import { useState, useActionState } from "react";

import { Button } from "@/components/ui/button";
import { SubmitButton } from "@/components/forms/submit-button";
import { FormMessage } from "@/components/ui/form-message";
import { initialFormState } from "@/features/identity/form-state";
import { submitSellerVerificationAction } from "@/features/vendors/onboarding-actions";
import { LegalAcceptanceChecks } from "@/features/legal/legal-acceptance-form";
import type { LegalAcceptanceControl } from "@/features/legal/ticks";
import {
  VERIFICATION_STEPS,
  evaluateVerificationProgress,
  verificationStepHref,
  type VerificationDocumentLike,
  type VerificationSlotField,
  type VerificationVendorState,
} from "@/features/vendors/verification";
import { useT } from "@/i18n/client";
import { cn } from "@/lib/utils/cn";

/**
 * The last page of step four: what an administrator is about to see, and the acknowledgement that
 * sends it.
 *
 * The captures themselves live on their own pages now, so this screen holds only the decision. It is
 * rebuilt from the stored rows on every render, which is what makes it safe to arrive at by typing,
 * by refreshing, or from the phone that took the face photo — a summary assembled from browser memory
 * would be a summary of whatever that tab last happened to see.
 *
 * The one piece of state is the consent tick, and it is deliberately not remembered anywhere: an
 * acknowledgement the seller has to give on the page that shows them what they are acknowledging is
 * the whole value of the checkbox.
 */
export function VerificationSummary({
  documents,
  vendor,
  acceptance = [],
}: {
  documents: VerificationDocumentLike[];
  vendor: VerificationVendorState;
  /** Computed on the server for the seller capacity: empty while no document in the pack is published. */
  acceptance?: readonly LegalAcceptanceControl[];
}) {
  const t = useT();
  const [state, formAction] = useActionState(submitSellerVerificationAction, initialFormState);
  const [consent, setConsent] = useState(false);
  const progress = evaluateVerificationProgress(documents, vendor);
  const consentId = "verification-consent";

  /** A slot is corrected on the capture page that owns it, never on this one. */
  const hrefFor = (field: VerificationSlotField) =>
    verificationStepHref(
      VERIFICATION_STEPS.find((step) => step.fields.includes(field))?.id ?? "nida",
    );

  return (
    <form
      action={formAction}
      className="mobile-fields grid gap-3 rounded-xl border border-border bg-surface p-4 sm:p-5"
    >
      {progress.missing.length > 0 ? (
        <div className="space-y-2 rounded-lg border border-clay/40 bg-clay-soft p-3.5">
          <p className="text-xs font-medium text-clay" role="alert">
            {t("studio.onboarding.remaining", {
              count: String(progress.missing.length),
            })}
          </p>
          <ul className="flex flex-wrap gap-2">
            {progress.missing.map((field) => (
              <li key={field}>
                <Button asChild size="md" variant="secondary">
                  <a href={hrefFor(field)}>{t(`studio.onboarding.slots.${field}.label`)}</a>
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {progress.outstanding.length > 0 ? (
        <div className="space-y-2 rounded-lg border border-clay/40 bg-clay-soft p-3.5">
          <p className="text-xs font-medium text-clay" role="alert">
            {t("studio.onboarding.outstandingNote", {
              count: String(progress.outstanding.length),
            })}
          </p>
          <ul className="flex flex-wrap gap-2">
            {progress.outstanding.map((field) => (
              <li key={field}>
                <Button asChild size="md" variant="secondary">
                  <a href={hrefFor(field)}>{t(`studio.onboarding.slots.${field}.label`)}</a>
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <ul className="grid gap-2">
        {progress.slots.map((slot) => (
          <li
            key={slot.field}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background px-3.5 py-2.5 text-sm"
          >
            <span className="min-w-0 break-words">
              {t(`studio.onboarding.slots.${slot.field}.label`)}
            </span>
            <span
              className={cn(
                "shrink-0 font-mono text-[0.625rem] tracking-[0.1em] uppercase",
                slot.missing || slot.needsAttention ? "text-clay" : "text-success",
              )}
            >
              {t(
                slot.missing
                  ? "studio.onboarding.summaryAbsent"
                  : slot.needsAttention
                    ? "studio.onboarding.summaryReplace"
                    : "studio.onboarding.summaryReady",
              )}
            </span>
          </li>
        ))}
      </ul>

      <div className="flex items-start gap-2.5 rounded-lg bg-accent-soft p-3.5">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />
        <p className="text-xs leading-5 text-accent">{t("studio.onboarding.summaryManualNote")}</p>
      </div>

      <label htmlFor={consentId} className="flex items-start gap-2.5 text-sm leading-6">
        <input
          id={consentId}
          name="consent"
          type="checkbox"
          value="true"
          checked={consent}
          onChange={(event) => setConsent(event.target.checked)}
          aria-invalid={state.fieldErrors?.consent ? true : undefined}
          className="mt-1 size-4 shrink-0 accent-[var(--color-accent)]"
        />
        <span>{t("studio.onboarding.consent")}</span>
      </label>

      {state.fieldErrors?.consent ? (
        <p className="text-xs leading-5 text-danger">{state.fieldErrors.consent}</p>
      ) : null}
      {state.fieldErrors?.documents ? (
        <p className="text-xs leading-5 text-danger">{state.fieldErrors.documents}</p>
      ) : null}
      {state.fieldErrors?.legalAcceptance ? (
        <p className="text-xs leading-5 text-danger">{state.fieldErrors.legalAcceptance}</p>
      ) : null}

      <LegalAcceptanceChecks documents={acceptance} heading={t("legal.acceptHeading")} />

      <FormMessage state={state} />

      <p className="text-[0.6875rem] leading-5 text-muted-foreground">
        {t("studio.onboarding.reviewWindow")}
      </p>

      <div className="mt-1 flex flex-wrap items-center gap-2 border-t border-border pt-4">
        <Button asChild size="md" variant="secondary">
          <a href={verificationStepHref("selfie")}>{t("studio.onboarding.back")}</a>
        </Button>
        <SubmitButton
          pendingLabel={t("studio.onboarding.submitting")}
          size="md"
          className="ms-auto w-full sm:w-auto"
          disabled={!progress.canSubmit || !consent}
        >
          {t("studio.onboarding.submit")}
        </SubmitButton>
      </div>
    </form>
  );
}
