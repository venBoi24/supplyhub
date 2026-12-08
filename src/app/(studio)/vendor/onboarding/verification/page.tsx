import type { Metadata } from "next";
import { ShieldCheck } from "lucide-react";
import { Suspense, cache } from "react";

import { Badge } from "@/components/ui/badge";
import { ClearHandoffParam } from "@/components/vendor/clear-handoff-param";
import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import { OnboardingStepper } from "@/components/vendor/onboarding-stepper";
import { SellerVerificationForm } from "@/components/vendor/seller-verification-form";
import { StudioPageHead } from "@/components/vendor/studio-page-head";
import { DOCUMENT_STATUS_LABEL_KEYS, documentStatusTone } from "@/features/delivery/status";
import { searchParamValue } from "@/features/admin/filters";
import { getVendorVerificationPack } from "@/features/vendors/queries";
import {
  isUnderReview,
  isVerificationHandoffState,
  needsResubmission,
  type VerificationHandoffState,
} from "@/features/vendors/verification";
import { requireOnboardingAccess } from "@/server/auth/guards";
import { redeemVerificationHandoff } from "@/server/vendors/verification-handoff";
import { getServerI18n } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("studio.onboarding.verificationTitle"),
    description: t("studio.onboarding.verificationIntro"),
    robots: { index: false, follow: false },
  };
}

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

export default function OnboardingVerificationPage({
  searchParams,
}: PageProps<"/vendor/onboarding/verification">) {
  return (
    <Suspense fallback={<VerificationSkeleton />}>
      <VerificationContent searchParams={searchParams} />
    </Suspense>
  );
}

/**
 * Step four: the three captures, the handoff link, and the submission.
 *
 * A `?handoff=<token>` query is spent here. The token is single-use, so it must not sit in the
 * address bar where a refresh, a share or a shoulder glance turns it into a live-looking code — but
 * the way it leaves is a `replaceState`, not a redirect. A redirect is a second full render on the
 * slowest device in the flow, which is precisely the phone that walked away from a desk to take one
 * photo, and the seller meets a blank screen for the privilege.
 *
 * The same reason shapes the rest of the file. Everything the gate already knows — the stepper, the
 * page head, and the banners that tell a seller what an administrator decided — paints from the
 * guard's own row. Spending the code and reading the captures are each behind their own boundary, so
 * a scanned link answers with something readable in the time of one database read, then fills in the
 * handoff banner and the form as their queries land. Before this split, the whole page waited for the
 * claim, and the claim is two writes deep.
 *
 * Nothing about the seller's progress is kept in the browser. The wizard is rebuilt from the
 * `vendor_documents` rows on every render, so a refresh, a log-out, or a different device all show
 * the same captures, and a failed request can never overwrite a saved one with an empty value.
 */
async function VerificationContent({
  searchParams,
}: {
  searchParams: PageProps<"/vendor/onboarding/verification">["searchParams"];
}) {
  const query = await searchParams;
  const token = searchParamValue(query.handoff);
  const queryState = searchParamValue(query.handoffState);
  const [{ t }, access] = await Promise.all([
    getServerI18n(),
    requireOnboardingAccess(
      "verification",
      // The handoff token travels with the sign-in redirect, otherwise a visitor who is not
      // signed in on the phone never reaches this page with the code it came to spend.
      token ? `/vendor/onboarding/verification?handoff=${encodeURIComponent(token)}` : undefined,
    ),
  ]);

  const vendor = access.vendor;
  // Two different answers arrive here: an outright rejection (which closes this step and sends the
  // seller to their appeal) and a request for specific captures again (which leaves it open, with
  // the reason on screen). `RESUBMISSION_REQUIRED` is the state the administrator actually set.
  const resubmissionRequested = vendor ? needsResubmission(vendor) : false;
  const rejected = vendor?.verificationStatus === "REJECTED" || resubmissionRequested;
  const underReview = vendor ? isUnderReview(vendor) : false;
  const submitted = searchParamValue(query.submitted) === "1";

  return (
    <>
      <OnboardingStepper
        state={{
          companyCompletedAt: access.vendor?.companyCompletedAt ?? null,
          shopCompletedAt: access.vendor?.shopCompletedAt ?? null,
          verificationSubmittedAt: access.vendor?.verificationSubmittedAt ?? null,
        }}
        active="verification"
      />

      <StudioPageHead
        title={t("studio.onboarding.verificationTitle")}
        description={t("studio.onboarding.verificationIntro")}
      />

      {submitted ? (
        <Notice tone="success" className="mb-4">
          {t("studio.onboarding.reviewSaved")} {t("studio.onboarding.reviewWindow")}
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

      {rejected ? (
        <Notice tone="danger" className="mb-4">
          {t("studio.onboarding.resubmissionRequired")}
          {vendor?.reviewNote ? ` ${vendor.reviewNote}` : ""}
        </Notice>
      ) : null}

      {underReview ? (
        <Notice tone="info" className="mb-4">
          {t("studio.onboarding.alreadySubmitted")}
        </Notice>
      ) : null}

      {vendor ? (
        <Suspense fallback={<CapturesSkeleton />}>
          <VerificationCaptures actorId={access.actor.id} token={token} queryState={queryState} />
        </Suspense>
      ) : null}
    </>
  );
}

/**
 * Spends the token this request carried and shows what the answer means.
 *
 * `claimHandoff` is React-`cache`d, so the captures boundary below asks the same question in the
 * same render and gets the same in-flight promise back — one spend per page view, whichever
 * boundary reaches it first.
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

/**
 * The saved captures and the wizard, which is the only part of this page that needs more than the
 * gate's own row. Kept behind its own boundary so a phone that scanned a code sees the answer first
 * and the form as soon as the documents arrive.
 */
async function VerificationCaptures({
  actorId,
  token,
  queryState,
}: {
  actorId: string;
  token: string | undefined;
  queryState: string | undefined;
}) {
  const claimed = token ? await claimHandoff(token, actorId) : null;
  const [{ t }, vendor] = await Promise.all([getServerI18n(), getVendorVerificationPack(actorId)]);

  if (!vendor) return null;

  const documents = vendor.documents;

  return (
    <>
      {documents.length > 0 ? (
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
      ) : null}

      <div className="max-w-3xl rounded-xl border border-border bg-surface p-4 sm:p-8">
        <div className="mb-5 flex items-start gap-3 rounded-lg bg-accent-soft p-3.5">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />
          <p className="text-xs leading-5 text-accent">{t("studio.onboarding.privacyNote")}</p>
        </div>
        <SellerVerificationForm
          intro={t("studio.onboarding.verificationFormIntro")}
          documents={documents}
          vendor={{
            status: vendor.status,
            verificationStatus: vendor.verificationStatus,
            verificationSubmittedAt: vendor.verificationSubmittedAt,
          }}
          handoffClaimed={handoffStateOf(queryState, claimed) === "claimed"}
        />
      </div>
    </>
  );
}

async function CapturesSkeleton() {
  const { t } = await getServerI18n();

  return (
    <div role="status" aria-label={t("studio.loadingProfile")}>
      <Skeleton className="h-[9.5rem] w-full max-w-3xl rounded-xl" />
      <Skeleton className="mt-4 h-[26rem] w-full max-w-3xl rounded-xl" />
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

async function VerificationSkeleton() {
  const { t } = await getServerI18n();

  return (
    <div role="status" aria-label={t("studio.loadingProfile")}>
      <Skeleton className="h-4 w-48" />
      <Skeleton className="mt-4 h-1.5 w-full max-w-md rounded-full" />
      <Skeleton className="mt-5 h-7 w-52" />
      <Skeleton className="mt-5 h-[32rem] w-full max-w-3xl rounded-xl" />
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

/** The whole step depends on the seller's own rows, so there is no static shell to promise here. */
export const instant = false;
