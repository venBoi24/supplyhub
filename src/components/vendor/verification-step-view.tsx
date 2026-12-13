import { ShieldCheck } from "lucide-react";
import { Suspense, cache } from "react";

import { Badge } from "@/components/ui/badge";
import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import { ClearHandoffParam } from "@/components/vendor/clear-handoff-param";
import { OnboardingStepper } from "@/components/vendor/onboarding-stepper";
import { StudioPageHead } from "@/components/vendor/studio-page-head";
import { VerificationCaptureStep } from "@/components/vendor/verification-capture-step";
import { VerificationStepTracker } from "@/components/vendor/verification-step-tracker";
import { VerificationSummary } from "@/components/vendor/verification-summary";
import { DOCUMENT_STATUS_LABEL_KEYS, documentStatusTone } from "@/features/delivery/status";
import {
  isUnderReview,
  isVerificationHandoffState,
  needsResubmission,
  verificationStepOf,
  type VerificationFlowStep,
  type VerificationHandoffState,
} from "@/features/vendors/verification";
import { legalAcceptanceViewForFlow } from "@/features/legal/acceptance-view";
import { getServerI18n } from "@/i18n/server";
import type { requireVerificationStepAccess } from "@/server/auth/guards";
import { redeemVerificationHandoff } from "@/server/vendors/verification-handoff";

/**
 * The shared body of the four step-four pages.
 *
 * Every one of them shows the same five things in the same order — how far the whole application is,
 * which capture this page owns, what an administrator already decided about it, the progress across
 * the three captures, and the control that answers it — so the arrangement lives once here and each
 * route only supplies its step. A seller who moves between the pages is meant to feel that they
 * changed page, not that they changed application.
 *
 * Nothing about the seller's progress is kept in the browser. The tracker, the panel and the summary
 * are rebuilt from the `vendor_documents` rows on every render, so a refresh, a log-out, or a
 * different device all show the same captures, and a failed request can never overwrite a saved one
 * with an empty value.
 */

/** One database write per render, however many times this segment is asked to produce its tree. */
const claimHandoff = cache(async (token: string, actorId: string) =>
  redeemVerificationHandoff({ token, actorId }),
);

/**
 * Which banner the handoff shows. What the database answered for this request wins over the query
 * word, so a hand-written `?handoffState=claimed` cannot dress an unscanned session up as a completed
 * handoff; an unknown word shows nothing.
 */
function handoffStateOf(
  queryState: string | undefined,
  outcome: Awaited<ReturnType<typeof claimHandoff>> | null,
) {
  const value = outcome?.status ?? queryState;
  return isVerificationHandoffState(value) ? value : null;
}

export async function VerificationStepView({
  step,
  access,
  token,
  queryState,
  showSavedCaptures = false,
}: {
  step: VerificationFlowStep;
  access: Awaited<ReturnType<typeof requireVerificationStepAccess>>;
  token: string | undefined;
  queryState: string | undefined;
  /** The review screen lists the whole pack; a capture page shows only its own. */
  showSavedCaptures?: boolean;
}) {
  const { t } = await getServerI18n();

  const { vendor, progress } = access;
  const definition = verificationStepOf(step);
  const titleKey = definition?.titleKey ?? "studio.onboarding.summaryTitle";
  const hintKey = definition?.hintKey ?? "studio.onboarding.summaryIntro";

  // Two different answers arrive here: an outright rejection (which closes this step and sends the
  // seller to their appeal) and a request for specific captures again (which leaves it open, with
  // the reason on screen). `RESUBMISSION_REQUIRED` is the state the administrator actually set.
  // Handing in the pack is the moment a seller applies to the platform in their own name, so the
  // summary screen — not the camera pages — is where agreement belongs. The set comes from the server's
  // own reading of this vendor row and the registry.
  const acceptance =
    step === "summary"
      ? await legalAcceptanceViewForFlow(
          "SELLER_VERIFICATION",
          { vendorId: vendor.id },
          access.actor.id,
        )
      : null;

  const resubmissionRequested = needsResubmission(vendor);
  const rejected = vendor.verificationStatus === "REJECTED" || resubmissionRequested;
  const underReview = isUnderReview(vendor);

  return (
    <>
      <OnboardingStepper
        state={{
          companyCompletedAt: vendor.companyCompletedAt,
          shopCompletedAt: vendor.shopCompletedAt,
          verificationSubmittedAt: vendor.verificationSubmittedAt,
        }}
        active="verification"
      />

      <StudioPageHead title={t(titleKey)} description={t(hintKey)} />

      {rejected ? (
        <Notice tone="danger" className="mb-4">
          {t("studio.onboarding.resubmissionRequired")}
          {vendor.reviewNote ? ` ${vendor.reviewNote}` : ""}
        </Notice>
      ) : null}

      {underReview ? (
        <Notice tone="info" className="mb-4">
          {t("studio.onboarding.alreadySubmitted")}
        </Notice>
      ) : null}

      {/* The scanned code is spent here, in its own boundary: the answer it produces is one banner,
          and the page should not hold up the stepper for it. Without a token the URL's own outcome
          word still renders, so a refresh of a settled handoff keeps telling the truth. */}
      {token ? (
        <Suspense fallback={null}>
          <HandoffResolution token={token} actorId={access.actor.id} queryState={queryState} />
        </Suspense>
      ) : (
        <HandoffBanner state={handoffStateOf(queryState, null)} clearToken={false} />
      )}

      <VerificationStepTracker progress={progress} active={step} />

      {showSavedCaptures ? <SavedCaptures documents={access.pack.documents} /> : null}

      <div className="max-w-3xl rounded-xl border border-border bg-surface p-4 sm:p-8">
        <div className="mb-5 flex items-start gap-3 rounded-lg bg-accent-soft p-3.5">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />
          <p className="text-xs leading-5 text-accent">{t("studio.onboarding.privacyNote")}</p>
        </div>

        {step === "summary" ? (
          <VerificationSummary
            documents={access.pack.documents}
            acceptance={acceptance?.controls ?? []}
            vendor={{
              status: vendor.status,
              verificationStatus: vendor.verificationStatus,
              verificationSubmittedAt: vendor.verificationSubmittedAt,
            }}
          />
        ) : (
          <VerificationCaptureStep
            step={step}
            intro={t("studio.onboarding.verificationFormIntro")}
            documents={access.pack.documents}
            vendor={{
              status: vendor.status,
              verificationStatus: vendor.verificationStatus,
              verificationSubmittedAt: vendor.verificationSubmittedAt,
            }}
            handoffClaimed={handoffStateOf(queryState, null) === "claimed"}
          />
        )}
      </div>
    </>
  );
}

/**
 * Spends the token this request carried and shows what the answer means.
 *
 * `claimHandoff` is React-`cache`d, so the same question asked twice in one render comes back as one
 * in-flight promise — one spend per page view, whichever boundary reaches it first.
 */
async function HandoffResolution({
  token,
  actorId,
  queryState,
}: {
  token: string;
  actorId: string;
  queryState: string | undefined;
}) {
  const outcome = await claimHandoff(token, actorId);

  return <HandoffBanner state={handoffStateOf(queryState, outcome)} clearToken />;
}

/** The one place a handoff outcome becomes words the seller can read. */
async function HandoffBanner({
  state,
  clearToken,
}: {
  state: VerificationHandoffState | null;
  clearToken: boolean;
}) {
  const { t } = await getServerI18n();

  return (
    <>
      {clearToken ? <ClearHandoffParam state={state ?? "invalid"} /> : null}
      {state === "claimed" ? (
        <Notice tone="info" className="mb-4">
          {t("studio.onboarding.handoff.claimed")}
        </Notice>
      ) : null}
      {state === "other-account" ? (
        <Notice tone="danger" className="mb-4">
          {t("studio.onboarding.handoff.otherAccount")}
        </Notice>
      ) : null}
      {state === "invalid" ? (
        <Notice tone="warning" className="mb-4">
          {t("studio.onboarding.handoff.invalid")}
        </Notice>
      ) : null}
    </>
  );
}

/** Everything on file, in one list, so the review screen can be checked against the sender's memory. */
async function SavedCaptures({
  documents,
}: {
  documents: Awaited<ReturnType<typeof requireVerificationStepAccess>>["pack"]["documents"];
}) {
  const { t } = await getServerI18n();

  if (documents.length === 0) return null;

  return (
    <section className="mb-4 rounded-xl border border-border bg-surface p-4 sm:p-5">
      <h2 className="text-sm font-medium">{t("studio.onboarding.savedCaptures")}</h2>
      <ul className="mt-3 grid gap-3 sm:grid-cols-2">
        {documents.map((document) => (
          <li
            key={document.id}
            className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background px-3 py-2"
          >
            <span className="min-w-0 truncate text-xs">
              {t(`studio.onboarding.documentTypes.${document.type}`)}
            </span>
            <Badge tone={documentStatusTone(document.status)} className="shrink-0">
              {t(DOCUMENT_STATUS_LABEL_KEYS[document.status])}
            </Badge>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** One loading shape for every capture page, so a slow read never shows a half-built form. */
export async function VerificationStepSkeleton() {
  const { t } = await getServerI18n();

  return (
    <div role="status" aria-label={t("studio.loadingProfile")}>
      <Skeleton className="h-4 w-48" />
      <Skeleton className="mt-4 h-1.5 w-full max-w-md rounded-full" />
      <Skeleton className="mt-5 h-7 w-52" />
      <Skeleton className="mt-5 h-[26rem] w-full max-w-3xl rounded-xl" />
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}
