"use client";

import { useActionState } from "react";

import { CourierStepActions } from "@/components/delivery/courier-step-actions";
import { Field } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { Notice } from "@/components/ui/notice";
import { courierReviewStepAction } from "@/features/delivery/courier-onboarding-actions";
import { initialFormState } from "@/features/identity/form-state";
import { LegalAcceptanceChecks } from "@/features/legal/legal-acceptance-form";
import type { LegalAcceptanceControl } from "@/features/legal/ticks";
import { useT } from "@/i18n/client";
import { cn } from "@/lib/utils/cn";

export interface CourierReviewSection {
  href: string;
  label: string;
  complete: boolean;
  lines: string[];
}

/**
 * The last page: everything the applicant entered, read back from the database rather than from
 * browser memory, and one decision left to make.
 *
 * Submit is the only action that moves the application out of DRAFT. Nothing before it announces
 * anything to the review team, so an abandoned registration stays a draft instead of queueing a
 * half-finished application for an administrator.
 */
export function CourierReviewStepForm({
  sections,
  documents,
  acceptance = [],
  missingStep = null,
}: {
  sections: CourierReviewSection[];
  documents: string[];
  /** Computed on the server from the applicant's own profile: which delivery pack binds them. */
  acceptance?: readonly LegalAcceptanceControl[];
  /** The first step still incomplete, named so the applicant knows exactly what to finish. */
  missingStep?: { href: string; label: string } | null;
}) {
  const t = useT();
  const [state, action] = useActionState(courierReviewStepAction, initialFormState);
  const errors = state.fieldErrors;
  const canSubmit = missingStep === null;

  return (
    <form action={action} className="space-y-6">
      <FormMessage state={state} />

      <section className="space-y-3">
        <h2 className="font-display text-lg font-medium tracking-[-0.01em]">
          {t("delivery.courierOnboarding.summaryTitle")}
        </h2>
        <p className="text-xs leading-5 text-muted-foreground">
          {t("delivery.courierOnboarding.summaryIntro")}
        </p>

        <div className="grid gap-3 sm:grid-cols-2">
          {sections.map((section) => (
            <div
              key={section.href}
              className={cn(
                "rounded-lg border p-4",
                section.complete ? "border-border bg-surface" : "border-danger/40 bg-surface-muted",
              )}
            >
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="text-sm font-semibold">{section.label}</h3>
                <a
                  href={section.href}
                  className="shrink-0 rounded text-xs text-muted-foreground underline underline-offset-4 transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  {t("delivery.courierOnboarding.editStep", { step: section.label })}
                </a>
              </div>
              {section.complete ? (
                <ul className="mt-2 space-y-1 text-xs leading-5 text-muted-foreground">
                  {section.lines.map((line) => (
                    <li key={line} className="break-words">
                      {line}
                    </li>
                  ))}
                </ul>
              ) : (
                <p role="alert" className="mt-2 text-xs leading-5 text-danger">
                  {errors?.[section.href] ??
                    t("delivery.courierOnboarding.errors.stepIncompleteShort")}
                </p>
              )}
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="font-display text-lg font-medium tracking-[-0.01em]">
          {t("delivery.courierOnboarding.documentsHeading")}
        </h2>
        {documents.length > 0 ? (
          <ul className="list-disc space-y-1 pl-5 text-xs leading-5 text-muted-foreground">
            {documents.map((document) => (
              <li key={document}>{document}</li>
            ))}
          </ul>
        ) : (
          <p className="text-xs leading-5 text-muted-foreground">
            {t("delivery.courierOnboarding.noDocuments")}
          </p>
        )}
      </section>

      <Field
        label={t("delivery.courierOnboarding.consent")}
        htmlFor="courier-consent"
        error={errors?.consent ?? (state.status === "error" && !errors ? state.message : undefined)}
      >
        <label className="flex items-start gap-3 text-sm">
          <input
            id="courier-consent"
            name="consent"
            type="checkbox"
            value="true"
            defaultChecked={state.values?.consent === "true"}
            className="mt-0.5 size-4 shrink-0 rounded border-border"
            aria-invalid={errors?.consent ? true : undefined}
          />
          <span>{t("delivery.courierOnboarding.consent")}</span>
        </label>
      </Field>

      <LegalAcceptanceChecks documents={acceptance} heading={t("legal.acceptHeading")} />

      <p className="text-xs leading-5 text-muted-foreground">{t("auth.courierAccountNote")}</p>

      {missingStep ? (
        <Notice tone="warning">
          {t("delivery.courierOnboarding.errors.stepIncomplete", { step: missingStep.label })}{" "}
          <a href={missingStep.href} className="font-semibold underline underline-offset-4">
            {t("delivery.courierOnboarding.editStep", { step: missingStep.label })}
          </a>
        </Notice>
      ) : null}

      <CourierStepActions
        backHref="/courier/register/service"
        submitHidden={!canSubmit}
        submitLabel={t("delivery.courierOnboarding.confirmSubmit")}
        pendingLabel={t("delivery.courierOnboarding.submitting")}
      />
    </form>
  );
}
