"use client";

import { useActionState } from "react";
import Link from "next/link";

import { SubmitButton } from "@/components/forms/submit-button";
import { FormMessage } from "@/components/ui/form-message";
import { Notice } from "@/components/ui/notice";
import { initialFormState } from "@/features/identity/form-state";
import { acceptLegalDocumentsAction } from "@/features/legal/actions";
import { legalAcceptanceTickName, type LegalAcceptanceControl } from "@/features/legal/ticks";
import { useT } from "@/i18n/client";

export type { LegalAcceptanceControl };

/**
 * The acceptance checkboxes, one per document.
 *
 * Each box is unchecked when it is drawn and `required`, so a partial agreement cannot be submitted and
 * the browser names the document still unticked. There is deliberately no select-all, and nothing here
 * reads or writes a marketing preference — those stay a separate, optional choice elsewhere (§8.6).
 *
 * The gate is not only client-side. Every writer re-derives the same document set from the session and
 * the registry and refuses a submission that leaves any of it out, so this UI asks for a decision rather
 * than declaring what the decision was, and a tampered submission stores nothing different.
 */
export function LegalAcceptanceChecks({
  documents,
  heading,
  className,
}: {
  documents: readonly LegalAcceptanceControl[];
  heading?: string;
  className?: string;
}) {
  const t = useT();

  // Nothing published for this capacity means nothing to agree to yet, so a registration form keeps the
  // shape it had before this feature existed rather than showing a box no submission could answer for.
  if (documents.length === 0) {
    return null;
  }

  return (
    <div data-legal-acceptance-checks className={className}>
      {heading ? (
        <p className="text-[0.8125rem] font-semibold tracking-[-0.01em]">{heading}</p>
      ) : null}
      <p className="mt-1.5 text-xs leading-5 text-muted-foreground">{t("legal.acceptIntro")}</p>

      <div className="mt-3 space-y-3">
        {documents.map((document) => {
          const name = legalAcceptanceTickName(document.code);

          return (
            <div
              key={document.code}
              className="rounded-lg border border-border bg-surface-muted px-4 py-3.5"
            >
              <div className="flex items-start gap-3">
                <input
                  id={name}
                  name={name}
                  type="checkbox"
                  value="true"
                  required
                  className="mt-0.5 size-4 shrink-0 rounded border-border accent-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  aria-describedby={`${name}-meta`}
                />
                <div className="min-w-0 flex-1">
                  <label htmlFor={name} className="block cursor-pointer text-sm leading-6">
                    {t("legal.acceptCheckbox", { label: t(document.labelKey) })}
                  </label>
                  <p id={`${name}-meta`} className="mt-1.5 text-xs leading-5 text-muted-foreground">
                    {t("legal.acceptVersion", { version: document.version })}
                    <span aria-hidden="true"> · </span>
                    {document.title}
                    <span aria-hidden="true"> · </span>
                    {t("legal.fingerprint")}{" "}
                    <code className="font-mono break-all">{document.fingerprintLabel}</code>
                  </p>
                  <Link
                    href={`/legal/${document.slug}`}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-2 inline-flex w-fit rounded-sm text-xs text-accent underline-offset-4 transition-colors hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    {t("legal.acceptReadDocument")}
                  </Link>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export interface LegalAcceptanceFormProps {
  documents: readonly LegalAcceptanceControl[];
  /** Shown instead of controls when there is nothing to accept: none published, or already current. */
  note?: string;
}

/**
 * The self-service form on the account settings page, where a person who already holds an account records
 * agreement to the documents that bind their current capacity — including a version republished after they
 * joined, which arrives here as a new outstanding document without disturbing the record of the one they
 * already agreed to.
 */
export function LegalAcceptanceForm({ documents, note }: LegalAcceptanceFormProps) {
  const t = useT();
  const [state, action] = useActionState(acceptLegalDocumentsAction, initialFormState);

  if (documents.length === 0) {
    return (
      <div data-legal-acceptance="nothing">
        <Notice tone="info">{note ?? t("legal.acceptNothingOutstanding")}</Notice>
      </div>
    );
  }

  return (
    <form data-legal-acceptance="form" action={action} className="space-y-5">
      <FormMessage state={state} />

      <LegalAcceptanceChecks documents={documents} />

      <SubmitButton pendingLabel={t("legal.acceptSaving")} variant="accent" className="w-fit">
        {t("legal.acceptSubmit")}
      </SubmitButton>
    </form>
  );
}
