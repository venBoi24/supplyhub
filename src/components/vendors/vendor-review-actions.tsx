"use client";

import { useActionState } from "react";

import { SubmitButton } from "@/components/forms/submit-button";
import { Textarea } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { initialFormState } from "@/features/identity/form-state";
import {
  requestVendorResubmissionAction,
  reviewVendorApplicationAction,
} from "@/features/vendors/actions";
import type { ApprovalReadinessReason } from "@/features/vendors/verification";
import { useT } from "@/i18n/client";

/** One live capture an administrator can name, whatever their decision on it was. */
export interface ReviewableVendorDocument {
  id: string;
  type: string;
  status: string;
}

/** Why the shop answer is blocked, said in the same words the action refuses with. */
const BLOCK_MESSAGE_KEYS = {
  ready: "",
  no_documents: "admin.noVerificationDocuments",
  incomplete: "admin.errors.approvalSetIncomplete",
  needs_attention: "admin.errors.approvalSetNeedsAttention",
} as const satisfies Record<ApprovalReadinessReason, string>;

/**
 * The three answers a review has: open the studio, send specific captures back, or reject.
 *
 * The middle one matters because a submission is not one image. A seller whose licence is fine and
 * whose card back is blurry should not lose the application over it, and should not have to guess
 * which file an administrator meant — so the captures are ticked by name and the note is mandatory.
 * Every decision is written by the action to the audit log with the admin's own id.
 *
 * The list is every live capture, each with the decision already recorded on it, and the approve
 * column says out loud when the shop cannot be opened yet. `approvalBlocked` comes from the same
 * `evaluateApprovalReadiness` the action runs, so the button is never contradicted by the page.
 */
export function VendorReviewActions({
  vendorId,
  documents,
  approvalBlocked = null,
}: {
  vendorId: string;
  documents: ReviewableVendorDocument[];
  approvalBlocked?: ApprovalReadinessReason | null;
}) {
  const t = useT();
  const [approveState, approveAction] = useActionState(
    reviewVendorApplicationAction,
    initialFormState,
  );
  const [rejectState, rejectAction] = useActionState(
    reviewVendorApplicationAction,
    initialFormState,
  );
  const [resubmitState, resubmitAction] = useActionState(
    requestVendorResubmissionAction,
    initialFormState,
  );

  const noteId = `review-note-${vendorId}`;
  const resubmitNoteId = `resubmit-note-${vendorId}`;

  return (
    <div className="mt-6 grid gap-4 border-t border-border pt-5 lg:grid-cols-3">
      <div className="space-y-3">
        <p className="font-mono text-[0.625rem] tracking-[0.14em] text-muted-foreground uppercase">
          {t("studio.reviewApprove")}
        </p>
        <p className="text-sm leading-5 text-muted-foreground">{t("studio.reviewApproveBody")}</p>
        <form action={approveAction} className="space-y-3">
          <input type="hidden" name="vendorId" value={vendorId} />
          <input type="hidden" name="decision" value="approve" />
          <FormMessage state={approveState} />
          <SubmitButton pendingLabel={t("studio.approvingPending")} size="sm">
            {t("studio.approveStudio")}
          </SubmitButton>
        </form>
        {approvalBlocked ? (
          <p className="text-sm leading-5 text-warning">{t(BLOCK_MESSAGE_KEYS[approvalBlocked])}</p>
        ) : null}
      </div>

      <div className="space-y-3">
        <p className="font-mono text-[0.625rem] tracking-[0.14em] text-muted-foreground uppercase">
          {t("studio.reviewResubmit")}
        </p>
        <p className="text-sm leading-5 text-muted-foreground">{t("studio.reviewResubmitBody")}</p>
        <form action={resubmitAction} className="space-y-3">
          <input type="hidden" name="vendorId" value={vendorId} />
          <FormMessage state={resubmitState} />

          {documents.length > 0 ? (
            <fieldset className="space-y-2">
              <legend className="font-mono text-[0.625rem] tracking-[0.14em] text-muted-foreground uppercase">
                {t("studio.resubmitDocuments")}
              </legend>
              {documents.map((document, index) => (
                <label
                  key={document.id}
                  className="flex items-start gap-2.5 rounded-lg border border-border bg-background px-3 py-2.5 text-sm"
                >
                  <input
                    type="checkbox"
                    name="documentIds"
                    value={document.id}
                    defaultChecked={index === 0}
                    className="mt-0.5 size-4 shrink-0 rounded border-border"
                  />
                  <span className="min-w-0">
                    {t(`studio.onboarding.documentTypes.${document.type}`)}
                    <span className="ml-1.5 text-xs whitespace-nowrap text-muted-foreground">
                      · {t(`delivery.statuses.document.${document.status}`)}
                    </span>
                  </span>
                </label>
              ))}
            </fieldset>
          ) : (
            <p className="text-sm leading-5 text-muted-foreground">
              {t("admin.noDocumentsUploaded")}
            </p>
          )}
          {resubmitState.fieldErrors?.documentIds ? (
            <p className="text-sm text-danger">{resubmitState.fieldErrors.documentIds}</p>
          ) : null}

          <label htmlFor={resubmitNoteId} className="sr-only">
            {t("studio.resubmitReason")}
          </label>
          <Textarea
            id={resubmitNoteId}
            name="reason"
            placeholder={t("studio.resubmitReasonPlaceholder")}
            aria-invalid={resubmitState.fieldErrors?.reason ? true : undefined}
            aria-describedby={
              resubmitState.fieldErrors?.reason ? `${resubmitNoteId}-error` : undefined
            }
            className="min-h-24"
          />
          {resubmitState.fieldErrors?.reason ? (
            <p id={`${resubmitNoteId}-error`} className="text-sm text-danger">
              {resubmitState.fieldErrors.reason}
            </p>
          ) : null}
          <SubmitButton
            pendingLabel={t("studio.resubmitPending")}
            variant="secondary"
            size="sm"
            disabled={documents.length === 0}
          >
            {t("studio.requestResubmission")}
          </SubmitButton>
        </form>
      </div>

      <div className="space-y-3">
        <p className="font-mono text-[0.625rem] tracking-[0.14em] text-muted-foreground uppercase">
          {t("studio.reviewReject")}
        </p>
        <form action={rejectAction} className="space-y-3">
          <input type="hidden" name="vendorId" value={vendorId} />
          <input type="hidden" name="decision" value="reject" />
          <FormMessage state={rejectState} />
          <label htmlFor={noteId} className="sr-only">
            {t("studio.rejectionReason")}
          </label>
          <Textarea
            id={noteId}
            name="note"
            placeholder={t("studio.rejectionReasonPlaceholder")}
            aria-invalid={rejectState.fieldErrors?.note ? true : undefined}
            aria-describedby={rejectState.fieldErrors?.note ? `${noteId}-error` : undefined}
            className="min-h-24"
          />
          {rejectState.fieldErrors?.note ? (
            <p id={`${noteId}-error`} className="text-sm text-danger">
              {rejectState.fieldErrors.note}
            </p>
          ) : null}
          <SubmitButton pendingLabel={t("studio.rejectingPending")} variant="secondary" size="sm">
            {t("studio.rejectApplication")}
          </SubmitButton>
        </form>
      </div>
    </div>
  );
}
