import type { Metadata } from "next";
import { FileText, IdCard, ScanFace, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import {
  CourierBackLink,
  CourierEmptyState,
  CourierFacts,
  CourierPageHeader,
  CourierPanel,
  CourierPanelHeading,
} from "@/components/delivery/courier-ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import { IDENTITY_SLOTS } from "@/features/delivery/identity-rules";
import {
  courierApplicationLifecycle,
  courierLifecycleLabelKey,
  courierLifecycleTone,
  getCourierDocumentIssues,
  getCourierVerificationState,
  type CourierVerificationState,
} from "@/features/delivery/courier-status";
import { DOCUMENT_STATUS_LABEL_KEYS, documentStatusTone } from "@/features/delivery/status";
import { getServerI18n } from "@/i18n/server";
import { requireApprovedCourier } from "@/server/auth/guards";
import { loadCourierOnboardingRow } from "@/server/delivery/courier-onboarding-row";
import { getCourierProfileByUser } from "@/server/delivery/queries";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.courierApp.settingsVerification.title"),
    description: t("delivery.courierApp.settingsVerification.description"),
    robots: { index: false, follow: false },
  };
}

export default function CourierSettingsVerificationPage() {
  return (
    <Suspense fallback={<VerificationSkeleton />}>
      <VerificationContent />
    </Suspense>
  );
}

async function VerificationContent() {
  const [{ t, formatDate }, { actor }] = await Promise.all([
    getServerI18n(),
    requireApprovedCourier("/courier/settings/verification"),
  ]);
  const [profile, row] = await Promise.all([
    getCourierProfileByUser(actor.id),
    loadCourierOnboardingRow(actor.id),
  ]);

  if (!profile) {
    return <Notice tone="warning">{t("account.settings.signInAgain")}</Notice>;
  }

  const ns = "delivery.courierApp.settingsVerification";
  const application = profile.applications[0] ?? null;
  const documents = application?.documents ?? [];
  const lifecycle = courierApplicationLifecycle(profile.status, application?.status ?? null);
  const verificationState = getCourierVerificationState(documents);
  const issues = getCourierDocumentIssues(documents);
  const reviewNote = application?.rejectionReason ?? application?.reviewNote ?? null;
  const newestOfType = (type: string) => documents.find((document) => document.type === type);

  return (
    <>
      <CourierBackLink
        href="/courier/settings"
        label={t("delivery.courierApp.settings.backSettings")}
      />
      <CourierPageHeader
        eyebrow={t("delivery.courierApp.settings.title")}
        title={t(`${ns}.title`)}
        description={t(`${ns}.description`)}
        action={
          <Badge tone={courierLifecycleTone(lifecycle)}>
            {t(courierLifecycleLabelKey(lifecycle, profile.registrationSource))}
          </Badge>
        }
      />

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <CourierPanel className="overflow-hidden lg:col-span-2">
          <CourierPanelHeading
            icon={ShieldCheck}
            title={t(`${ns}.statusTitle`)}
            meta={
              <Badge tone={verificationState === "verified" ? "success" : "accent"}>
                {t(`delivery.courier.verification.${verificationState}`)}
              </Badge>
            }
          />
          <div className="space-y-3 p-4 sm:p-5">
            <p className="text-xs leading-5 text-muted-foreground">
              {t(STATE_NOTE_KEYS[verificationState])}
            </p>
            {lifecycle === "approved" ? (
              <Notice tone="success">{t(`${ns}.approvedNote`)}</Notice>
            ) : null}
            {reviewNote && (lifecycle === "rejected" || lifecycle === "resubmission") ? (
              <Notice tone="warning">
                <span className="font-medium">{t("delivery.identity.applicationNote")}</span>
                <span className="mt-1 block">{reviewNote}</span>
              </Notice>
            ) : null}
            <CourierFacts
              items={[
                {
                  label: t("delivery.courierApp.application.submittedOn"),
                  value: application?.submittedAt ? formatDate(application.submittedAt) : "—",
                },
                {
                  label: t(`${ns}.reviewedLabel`),
                  value: application?.reviewedAt ? formatDate(application.reviewedAt) : "—",
                },
                {
                  label: t("delivery.common.approvedOn"),
                  value: profile.approvedAt ? formatDate(profile.approvedAt) : "—",
                },
                {
                  label: t(`${ns}.identityConfirmedLabel`),
                  value: profile.identityConfirmedAt
                    ? formatDate(profile.identityConfirmedAt)
                    : "—",
                },
                {
                  label: t(`${ns}.resubmissionsLabel`),
                  value: String(application?.resubmissionCount ?? 0),
                },
                {
                  label: t(`${ns}.documentsLabel`),
                  value: String(documents.length),
                },
              ]}
            />
          </div>
        </CourierPanel>

        <CourierPanel className="overflow-hidden">
          <CourierPanelHeading icon={ScanFace} title={t(`${ns}.checklistTitle`)} />
          <ul className="divide-y divide-border/60">
            {IDENTITY_SLOTS.map((slot) => {
              const capture = newestOfType(slot.type);
              const legacy =
                !capture && verificationState === "verified" ? newestOfType("NATIONAL_ID") : null;
              const shown = capture ?? legacy;
              return (
                <li key={slot.type} className="flex items-start gap-3 px-4 py-3 sm:px-5">
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-semibold">{t(slot.labelKey)}</span>
                    <span className="mt-0.5 block text-[0.6875rem] leading-4 text-muted-foreground">
                      {t(slot.hintKey)}
                    </span>
                  </span>
                  {shown ? (
                    <a
                      href={`/api/delivery/documents/${shown.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="shrink-0 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                      <Badge tone={documentStatusTone(shown.status)}>
                        {t(DOCUMENT_STATUS_LABEL_KEYS[shown.status])}
                      </Badge>
                    </a>
                  ) : (
                    <span className="shrink-0 text-[0.6875rem] text-muted-foreground">
                      {t("delivery.identity.notCaptured")}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="border-t border-border/60 p-4 sm:p-5">
            <Button asChild variant="secondary" size="sm" className="w-fit">
              <Link href="/courier/identity">{t(`${ns}.captureAction`)}</Link>
            </Button>
          </div>
        </CourierPanel>

        <CourierPanel className="overflow-hidden">
          <CourierPanelHeading
            icon={FileText}
            title={t(`${ns}.documentsTitle`)}
            meta={
              issues.missing.length + issues.needsAttention.length > 0 ? (
                <Badge tone="clay">
                  {t(`${ns}.attentionCount`, {
                    count: issues.missing.length + issues.needsAttention.length,
                  })}
                </Badge>
              ) : undefined
            }
          />
          {documents.length === 0 ? (
            <CourierEmptyState
              icon={FileText}
              title={t(`${ns}.documentsTitle`)}
              body={t("delivery.courier.documentsIntro")}
            />
          ) : (
            <ul className="divide-y divide-border/60">
              {documents.map((document) => (
                <li
                  key={document.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5"
                >
                  <div className="min-w-0">
                    <a
                      href={`/api/delivery/documents/${document.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-medium underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                      {t(`delivery.documentTypes.${document.type}`)}
                    </a>
                    <p className="text-[0.6875rem] text-muted-foreground tabular-nums">
                      {formatDate(document.createdAt)}
                    </p>
                  </div>
                  <Badge tone={documentStatusTone(document.status)}>
                    {t(DOCUMENT_STATUS_LABEL_KEYS[document.status])}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
          <div className="border-t border-border/60 p-4 sm:p-5">
            <Button asChild variant="secondary" size="sm" className="w-fit">
              <Link href="/courier/documents">{t(`${ns}.addDocumentAction`)}</Link>
            </Button>
          </div>
        </CourierPanel>

        <CourierPanel className="overflow-hidden lg:col-span-2">
          <CourierPanelHeading icon={IdCard} title={t(`${ns}.licenceTitle`)} />
          <div className="p-4 sm:p-5">
            <CourierFacts
              items={[
                {
                  label: t("auth.drivingLicenceNumber"),
                  value: row?.licenceNumber || t("delivery.seller.noDocuments"),
                },
                { label: t("auth.licenceClass"), value: row?.licenceClass || "—" },
                {
                  label: t("auth.nationalIdNumber"),
                  value: profile.nationalIdNumber || t("delivery.seller.noDocuments"),
                },
                {
                  label: t(`${ns}.emergencyLabel`),
                  value:
                    profile.emergencyContactName && profile.emergencyContactPhone
                      ? `${profile.emergencyContactName} · ${profile.emergencyContactPhone}`
                      : "—",
                },
              ]}
            />
            <div className="mt-4 flex flex-wrap gap-2">
              <Button asChild variant="secondary" size="sm">
                <Link href="/courier/settings/vehicle">{t(`${ns}.vehicleAction`)}</Link>
              </Button>
              <Button asChild variant="ghost" size="sm">
                <Link href="/courier/details">{t("delivery.courierApp.detailsLink")}</Link>
              </Button>
            </div>
          </div>
        </CourierPanel>
      </div>
    </>
  );
}

/** The reviewer-facing wording already exists on the identity page; this maps the derived state onto it. */
const STATE_NOTE_KEYS: Record<CourierVerificationState, string> = {
  not_submitted: "delivery.identity.stateNotes.not_started",
  missing_required: "delivery.identity.stateNotes.not_started",
  needs_attention: "delivery.identity.stateNotes.needs_attention",
  pending: "delivery.identity.stateNotes.pending_review",
  verified: "delivery.identity.stateNotes.verified",
};

function VerificationSkeleton() {
  return (
    <div role="status" aria-label="Loading">
      <Skeleton className="h-4 w-28" />
      <Skeleton className="mt-4 h-8 w-64" />
      <div className="mt-5 space-y-4">
        <Skeleton className="h-40 w-full rounded-2xl" />
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-64 w-full rounded-2xl" />
          <Skeleton className="h-64 w-full rounded-2xl" />
        </div>
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  );
}

export const instant = false;
