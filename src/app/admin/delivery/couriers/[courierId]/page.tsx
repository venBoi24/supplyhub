import type { Metadata } from "next";
import { ClipboardCheck, FileCheck2, IdCard, MapPin, Truck } from "lucide-react";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { ActionForm } from "@/components/delivery/action-form";
import { Badge } from "@/components/ui/badge";
import { Field, Textarea } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import { reviewCourierApplicationAction } from "@/features/delivery/actions";
import {
  APPLICATION_STATUS_LABEL_KEYS,
  AVAILABILITY_LABEL_KEYS,
  VEHICLE_TYPE_LABEL_KEYS,
} from "@/features/delivery/status";
import {
  courierApplicationLifecycle,
  courierLifecycleLabelKey,
  courierLifecycleTone,
} from "@/features/delivery/courier-status";
import { requireAdmin } from "@/server/auth/guards";
import { evaluateApprovalForSource, type DocumentCheck } from "@/server/delivery/document-policy";
import {
  listCourierDecisionHistory,
  loadAdminCourierApplication,
  type CourierDecisionEntry,
} from "@/server/delivery/queries";
import { getServerI18n, type ServerI18n } from "@/i18n/server";

import { DocumentSlotCard, documentTypeViews, identitySlotViews } from "../../_ui/documents";
import {
  BackLink,
  DetailLine,
  DocumentChecklist,
  Empty,
  Section,
  documentGateState,
  documentGateTone,
} from "../../_ui/panels";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.admin.courierApplicationsTitle"),
    description: t("delivery.admin.courierApplicationsIntro"),
    robots: { index: false, follow: false },
  };
}

export default function AdminCourierDetailPage(
  props: PageProps<"/admin/delivery/couriers/[courierId]">,
) {
  return (
    <Suspense fallback={<CourierDetailSkeleton />}>
      <CourierDetailContent params={props.params} />
    </Suspense>
  );
}

async function CourierDetailContent({
  params,
}: {
  params: PageProps<"/admin/delivery/couriers/[courierId]">["params"];
}) {
  const { t, formatDate } = await getServerI18n();
  await requireAdmin();
  const routeParams = await params;
  const courier = await loadAdminCourierApplication(routeParams.courierId);

  if (!courier) notFound();

  const history = await listCourierDecisionHistory(courier.id);
  const application = courier.applications[0] ?? null;
  const documents = application?.documents ?? [];
  const liveVehicle = courier.vehicles[0] ?? null;
  const sellerManaged = courier.registrationSource === "SELLER_MANAGED";
  const lifecycle = courierApplicationLifecycle(courier.status, application?.status);
  const readiness = evaluateApprovalForSource({
    registrationSource: courier.registrationSource,
    documents,
    vehicleType: liveVehicle?.type ?? null,
    ownerType: liveVehicle?.ownerType ?? null,
    selfieSkipped: Boolean(courier.verificationSkippedAt),
  });
  const sellerName = courier.vendor?.companyName || courier.vendor?.name || null;
  const extraDocuments = documentTypeViews(documents, t);
  const vehicleReady = sellerManaged || liveVehicle !== null;
  const reviewOpen =
    application?.status === "PENDING_REVIEW" || application?.status === "UNDER_REVIEW";
  const isDraft = !application || application.status === "DRAFT";
  const canApprove = reviewOpen && readiness.ready && vehicleReady;
  const canSuspend =
    Boolean(application) &&
    !isDraft &&
    application?.status !== "SUSPENDED" &&
    application?.status !== "DEACTIVATED" &&
    application?.status !== "REJECTED" &&
    application?.status !== "RESUBMISSION_REQUIRED" &&
    courier.status !== "SUSPENDED" &&
    courier.status !== "DEACTIVATED";
  // The administrative reversal: an approved file can be put back in the queue. Nothing else
  // can be, because "waiting for review" only means something when no decision stands on it.
  const canReturnToReview = application?.status === "APPROVED";
  const satisfiedCount = readiness.checks.filter(
    (check) => check.outcome === "SATISFIED" || check.outcome === "SKIPPED",
  ).length;
  const vehicleChecks = sellerManaged
    ? []
    : readiness.checks.filter(
        (check) =>
          check.mandatory &&
          (check.type === "DRIVING_LICENCE" ||
            check.type === "VEHICLE_REGISTRATION" ||
            check.type === "VEHICLE_AUTHORIZATION"),
      );
  const blockingVehicle =
    !sellerManaged && !liveVehicle ? t("delivery.admin.vehicleRequirementLabel") : null;

  return (
    <div className="px-4 py-6 sm:px-6 lg:px-8">
      <BackLink href="/admin/delivery/couriers" label={t("delivery.admin.backToCouriers")} />

      <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] sm:text-[1.75rem]">
            {courier.legalName}
          </h1>
          <p className="mt-1 text-xs leading-5 text-muted-foreground sm:text-[0.8125rem]">
            {courier.user.email} · {courier.phone}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone={courierLifecycleTone(lifecycle)}>
            {t(courierLifecycleLabelKey(lifecycle, courier.registrationSource))}
          </Badge>
          <Badge tone={sellerManaged ? "clay" : "neutral"}>
            {t(`delivery.admin.source.${courier.registrationSource}`)}
          </Badge>
        </div>
      </div>

      <section
        id="application-review"
        aria-labelledby="application-review-heading"
        className="mt-5 scroll-mt-6 overflow-hidden rounded-xl border border-border bg-surface"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3.5">
          <div className="flex items-center gap-2">
            <ClipboardCheck className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <h2 id="application-review-heading" className="text-[0.8125rem] font-semibold">
              {t("delivery.admin.applicationReviewTitle")}
            </h2>
          </div>
          <Badge tone={courierLifecycleTone(lifecycle)}>
            {t(courierLifecycleLabelKey(lifecycle, courier.registrationSource))}
          </Badge>
        </div>

        <div className="grid gap-4 px-4 py-4 lg:grid-cols-[1.05fr_0.95fr]">
          <div className="min-w-0 space-y-4">
            <div>
              <dl>
                <DetailLine
                  label={t("delivery.admin.reviewStatusLabel")}
                  value={t(courierLifecycleLabelKey(lifecycle, courier.registrationSource))}
                />
                <DetailLine
                  label={t("delivery.admin.submittedOnLabel")}
                  value={
                    application?.submittedAt
                      ? formatDate(application.submittedAt)
                      : t("delivery.admin.notSubmitted")
                  }
                />
                <DetailLine
                  label={t("delivery.admin.resubmissionsLabel")}
                  value={
                    application && application.resubmissionCount > 0
                      ? String(application.resubmissionCount)
                      : undefined
                  }
                />
                <DetailLine
                  label={t("delivery.admin.reviewedByLabel")}
                  value={
                    application?.reviewedBy
                      ? application.reviewedBy.name || application.reviewedBy.email
                      : undefined
                  }
                />
                <DetailLine
                  label={t("delivery.admin.reviewedOnLabel")}
                  value={application?.reviewedAt ? formatDate(application.reviewedAt) : undefined}
                />
                <DetailLine
                  label={t("delivery.courier.reviewerNote")}
                  value={application?.reviewNote ?? undefined}
                />
                <DetailLine
                  label={t("delivery.admin.rejectionReason")}
                  value={application?.rejectionReason ?? undefined}
                />
              </dl>
            </div>

            {isDraft ? (
              <Notice tone="warning">
                <span className="font-medium">{t("delivery.admin.awaitingSubmission")}</span>
                <span className="mt-1 block">{t("delivery.admin.awaitingSubmissionBody")}</span>
              </Notice>
            ) : null}

            <div className="rounded-lg border border-border bg-surface-muted/30 p-3">
              <p className="text-xs font-semibold">{t("delivery.admin.identityTitle")}</p>
              <p
                className={
                  courier.identityConfirmedAt
                    ? "mt-1 text-xs leading-5 text-muted-foreground"
                    : "mt-1 text-xs leading-5 text-clay"
                }
              >
                {courier.identityConfirmedAt
                  ? t("delivery.admin.identityConfirmedOn", {
                      date: formatDate(courier.identityConfirmedAt),
                    })
                  : t("delivery.admin.identityNotConfirmed")}
              </p>
              <ul className="mt-2 space-y-1.5">
                <li className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span>{t("delivery.admin.identityDocumentLabel")}</span>
                  <Badge tone={documentGateTone(readiness.nationalId)}>
                    {documentGateState(readiness.nationalId, t)}
                  </Badge>
                </li>
                <li className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span>{t("delivery.admin.identitySelfieLabel")}</span>
                  <Badge tone={documentGateTone(readiness.selfie)}>
                    {documentGateState(readiness.selfie, t)}
                  </Badge>
                </li>
              </ul>
            </div>

            <div className="rounded-lg border border-border bg-surface-muted/30 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold">{t("delivery.admin.documentsSummaryTitle")}</p>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {t("delivery.admin.documentsSummaryCount", {
                    satisfied: satisfiedCount,
                    total: readiness.checks.length,
                  })}
                </span>
              </div>
              <ul className="mt-2 space-y-1.5">
                {readiness.checks
                  .filter((check) => check.mandatory)
                  .map((check) => (
                    <li
                      key={check.type}
                      className="flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <span>{t(`delivery.documentTypes.${check.type}`)}</span>
                      <Badge tone={documentGateTone(check)}>{documentGateState(check, t)}</Badge>
                    </li>
                  ))}
              </ul>
            </div>

            <div className="rounded-lg border border-border bg-surface-muted/30 p-3">
              <p className="text-xs font-semibold">{t("delivery.admin.vehicleSummaryTitle")}</p>
              <p className="mt-1 text-xs leading-5">
                {liveVehicle
                  ? t("delivery.admin.vehicleOnFile", {
                      type: t(VEHICLE_TYPE_LABEL_KEYS[liveVehicle.type]),
                      plate: liveVehicle.plateNumber ?? "—",
                    })
                  : t("delivery.admin.vehicleMissing")}
              </p>
              {vehicleChecks.length > 0 ? (
                <ul className="mt-2 space-y-1.5">
                  {[
                    readiness.checks.find((check) => check.type === "DRIVING_LICENCE"),
                    readiness.checks.find((check) => check.type === "VEHICLE_REGISTRATION"),
                    readiness.vehicleAuthorization,
                  ]
                    .filter(
                      (check): check is DocumentCheck =>
                        Boolean(check) && Boolean(check?.mandatory),
                    )
                    .map((check) => (
                      <li
                        key={check.type}
                        className="flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <span>{t(`delivery.documentTypes.${check.type}`)}</span>
                        <Badge tone={documentGateTone(check)}>{documentGateState(check, t)}</Badge>
                      </li>
                    ))}
                </ul>
              ) : null}
            </div>

            <div className="rounded-lg border border-border bg-surface-muted/30 p-3">
              <p className="text-xs font-semibold">{t("delivery.admin.outstandingTitle")}</p>
              {readiness.blocking.length === 0 && !blockingVehicle ? (
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  {t("delivery.admin.outstandingNone")}
                </p>
              ) : (
                <ul className="mt-2 space-y-1.5">
                  {readiness.blocking.map((check) => (
                    <li
                      key={check.type}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface px-3 py-2 text-xs"
                    >
                      <span>{t(`delivery.documentTypes.${check.type}`)}</span>
                      <Badge tone={documentGateTone(check)}>{documentGateState(check, t)}</Badge>
                    </li>
                  ))}
                  {blockingVehicle ? (
                    <li className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface px-3 py-2 text-xs">
                      <span>{blockingVehicle}</span>
                      <Badge tone="danger">{t("delivery.admin.vehicleMissing")}</Badge>
                    </li>
                  ) : null}
                </ul>
              )}
            </div>

            <div className="rounded-lg border border-border bg-surface-muted/30 p-3">
              <p className="text-xs font-semibold">{t("delivery.admin.previousDecisionsTitle")}</p>
              {history.length === 0 ? (
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  {t("delivery.admin.noPreviousDecisions")}
                </p>
              ) : (
                <ol className="mt-2 space-y-1.5">
                  {history.map((entry) => (
                    <DecisionHistoryRow
                      key={entry.id}
                      entry={entry}
                      t={t}
                      formatDate={formatDate}
                    />
                  ))}
                </ol>
              )}
            </div>
          </div>

          <div className="min-w-0 space-y-3 lg:border-l lg:border-border lg:pl-4">
            <h3 className="font-display text-sm font-semibold tracking-[-0.01em]">
              {t("delivery.admin.decisionTitle")}
            </h3>

            {isDraft ? (
              <p className="text-xs leading-5 text-muted-foreground">
                {t("delivery.admin.awaitingSubmissionBody")}
              </p>
            ) : null}

            {reviewOpen && application ? (
              <>
                {canApprove ? (
                  <div className="rounded-lg border border-accent/30 bg-accent-soft/30 p-4">
                    <p className="font-display text-sm font-semibold tracking-[-0.01em]">
                      {t("delivery.admin.approveTitle")}
                    </p>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">
                      {t("delivery.admin.approveHint")}
                    </p>
                    <div className="mt-3">
                      <ActionForm
                        action={reviewCourierApplicationAction}
                        submitLabel={t("delivery.admin.approveSubmit")}
                        pendingLabel={t("delivery.common.saving")}
                        size="md"
                      >
                        <input type="hidden" name="applicationId" value={application.id} />
                        <input type="hidden" name="decision" value="APPROVED" />
                        <label className="flex min-h-11 items-start gap-3 text-xs leading-5">
                          <input
                            id={`approve-confirm-${application.id}`}
                            name="confirm"
                            type="checkbox"
                            value="yes"
                            required
                            className="mt-0.5 size-4 shrink-0 rounded border-border"
                          />
                          <span>{t("delivery.admin.approveConfirm")}</span>
                        </label>
                        <Field
                          label={t("delivery.common.note")}
                          htmlFor={`approve-note-${application.id}`}
                        >
                          <Input
                            id={`approve-note-${application.id}`}
                            name="note"
                            maxLength={1000}
                          />
                        </Field>
                      </ActionForm>
                    </div>
                  </div>
                ) : (
                  <Notice tone="warning">
                    <span className="font-medium">{t("delivery.admin.blockedTitle")}</span>
                    <span className="mt-1 block">{t("delivery.admin.blockedBody")}</span>
                    <ul className="mt-2 space-y-1">
                      {readiness.blocking.map((check) => (
                        <li key={check.type} className="flex flex-wrap items-center gap-2">
                          <span>{t(`delivery.documentTypes.${check.type}`)}</span>
                          <Badge tone={documentGateTone(check)}>
                            {documentGateState(check, t)}
                          </Badge>
                        </li>
                      ))}
                      {blockingVehicle ? (
                        <li className="flex flex-wrap items-center gap-2">
                          <span>{blockingVehicle}</span>
                          <Badge tone="danger">{t("delivery.admin.vehicleMissing")}</Badge>
                        </li>
                      ) : null}
                    </ul>
                  </Notice>
                )}

                <div className="rounded-lg border border-border p-4">
                  <p className="font-display text-sm font-semibold tracking-[-0.01em]">
                    {t("delivery.admin.rejectTitle")}
                  </p>
                  <div className="mt-3">
                    <ActionForm
                      action={reviewCourierApplicationAction}
                      submitLabel={t("delivery.admin.rejectSubmit")}
                      pendingLabel={t("delivery.common.saving")}
                      variant="secondary"
                      size="md"
                    >
                      <input type="hidden" name="applicationId" value={application.id} />
                      <input type="hidden" name="decision" value="REJECTED" />
                      <Field
                        label={t("delivery.admin.rejectReasonLabel")}
                        hint={t("delivery.admin.rejectReasonHint")}
                        htmlFor={`reject-note-${application.id}`}
                      >
                        <Textarea
                          id={`reject-note-${application.id}`}
                          name="note"
                          required
                          maxLength={1000}
                        />
                      </Field>
                    </ActionForm>
                  </div>
                </div>

                <div className="rounded-lg border border-border p-4">
                  <p className="font-display text-sm font-semibold tracking-[-0.01em]">
                    {t("delivery.admin.changesTitle")}
                  </p>
                  <div className="mt-3">
                    <ActionForm
                      action={reviewCourierApplicationAction}
                      submitLabel={t("delivery.admin.changesSubmit")}
                      pendingLabel={t("delivery.common.saving")}
                      variant="secondary"
                      size="md"
                    >
                      <input type="hidden" name="applicationId" value={application.id} />
                      <input type="hidden" name="decision" value="RESUBMISSION_REQUIRED" />
                      <Field
                        label={t("delivery.admin.changesNoteLabel")}
                        hint={t("delivery.admin.changesNoteHint")}
                        htmlFor={`changes-note-${application.id}`}
                      >
                        <Textarea
                          id={`changes-note-${application.id}`}
                          name="note"
                          required
                          maxLength={1000}
                        />
                      </Field>
                    </ActionForm>
                  </div>
                </div>
              </>
            ) : null}

            {!isDraft && lifecycle === "approved" && application?.status === "APPROVED" ? (
              <Notice tone="success">{t("delivery.admin.approvedHint")}</Notice>
            ) : null}

            {canReturnToReview && application ? (
              <div className="rounded-lg border border-border p-4">
                <p className="font-display text-sm font-semibold tracking-[-0.01em]">
                  {t("delivery.admin.returnTitle")}
                </p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  {t("delivery.admin.returnHint")}
                </p>
                <div className="mt-3">
                  <ActionForm
                    action={reviewCourierApplicationAction}
                    submitLabel={t("delivery.admin.returnSubmit")}
                    pendingLabel={t("delivery.common.saving")}
                    variant="secondary"
                    size="md"
                  >
                    <input type="hidden" name="applicationId" value={application.id} />
                    <input type="hidden" name="decision" value="PENDING_REVIEW" />
                    <label className="flex min-h-11 items-start gap-3 text-xs leading-5">
                      <input
                        id={`return-confirm-${application.id}`}
                        name="confirm"
                        type="checkbox"
                        value="yes"
                        required
                        className="mt-0.5 size-4 shrink-0 rounded border-border"
                      />
                      <span>{t("delivery.admin.returnConfirm")}</span>
                    </label>
                    <Field
                      label={t("delivery.common.note")}
                      htmlFor={`return-note-${application.id}`}
                    >
                      <Input id={`return-note-${application.id}`} name="note" maxLength={1000} />
                    </Field>
                  </ActionForm>
                </div>
              </div>
            ) : null}

            {!isDraft && (lifecycle === "rejected" || lifecycle === "resubmission") ? (
              <Notice tone="warning">
                {application?.rejectionReason ??
                  application?.reviewNote ??
                  t("delivery.admin.returnedHint")}
              </Notice>
            ) : null}

            {canSuspend && application ? (
              <div className="rounded-lg border border-border p-4">
                <p className="font-display text-sm font-semibold tracking-[-0.01em]">
                  {t("delivery.admin.suspendTitle")}
                </p>
                <div className="mt-3">
                  <ActionForm
                    action={reviewCourierApplicationAction}
                    submitLabel={t("delivery.admin.suspendSubmit")}
                    pendingLabel={t("delivery.common.saving")}
                    variant="secondary"
                    size="md"
                  >
                    <input type="hidden" name="applicationId" value={application.id} />
                    <input type="hidden" name="decision" value="SUSPENDED" />
                    <Field
                      label={t("delivery.admin.suspendReasonLabel")}
                      htmlFor={`suspend-note-${application.id}`}
                    >
                      <Textarea
                        id={`suspend-note-${application.id}`}
                        name="note"
                        required
                        maxLength={1000}
                      />
                    </Field>
                  </ActionForm>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      <div className="mt-3 grid items-start gap-3 xl:grid-cols-[0.85fr_1.15fr]">
        <div className="grid gap-3">
          <Section icon={IdCard} title={t("delivery.admin.personTitle")}>
            <dl className="px-4 py-1">
              <DetailLine label={t("delivery.common.name")} value={courier.legalName} />
              <DetailLine label={t("delivery.common.email")} value={courier.user.email} />
              <DetailLine label={t("delivery.common.phone")} value={courier.phone} />
              <DetailLine
                label={t("delivery.common.region")}
                value={`${courier.region}${courier.district ? `, ${courier.district}` : ""}`}
              />
              <DetailLine
                label={t("auth.nationalIdNumber")}
                value={courier.nationalIdNumber ?? undefined}
              />
              <DetailLine
                label={t("auth.dateOfBirth")}
                value={courier.dateOfBirth ? formatDate(courier.dateOfBirth) : undefined}
              />
              <DetailLine
                label={t("delivery.common.address")}
                value={courier.residentialAddress ?? undefined}
              />
              <DetailLine
                label={t("delivery.admin.licenceLabel")}
                value={
                  courier.licenceNumber
                    ? `${courier.licenceNumber}${courier.licenceClass ? ` (${courier.licenceClass})` : ""}`
                    : undefined
                }
              />
              <DetailLine
                label={t("delivery.common.availability")}
                value={t(AVAILABILITY_LABEL_KEYS[courier.availability])}
              />
              <DetailLine
                label={t("auth.emergencyContactName")}
                value={courier.emergencyContactName ?? undefined}
              />
              <DetailLine
                label={t("auth.emergencyContactPhone")}
                value={courier.emergencyContactPhone ?? undefined}
              />
              <DetailLine
                label={t("delivery.common.experience")}
                value={courier.experienceNote ?? undefined}
              />
              <DetailLine
                label={t("delivery.admin.associatedSeller")}
                value={sellerName ?? t("delivery.admin.source.INDEPENDENT")}
              />
              <DetailLine
                label={t("delivery.admin.registeredOn")}
                value={formatDate(courier.createdAt)}
              />
              <DetailLine
                label={t("delivery.admin.identityVerifiedOn")}
                value={
                  courier.identityConfirmedAt
                    ? formatDate(courier.identityConfirmedAt)
                    : t("delivery.seller.identityAwaiting")
                }
              />
            </dl>
          </Section>

          <Section icon={Truck} title={t("delivery.admin.vehicleTitle")}>
            {liveVehicle ? (
              <dl className="px-4 py-1">
                <DetailLine
                  label={t("delivery.common.vehicleType")}
                  value={t(VEHICLE_TYPE_LABEL_KEYS[liveVehicle.type])}
                />
                <DetailLine
                  label={t("delivery.common.make")}
                  value={liveVehicle.make ?? undefined}
                />
                <DetailLine
                  label={t("delivery.common.model")}
                  value={liveVehicle.model ?? undefined}
                />
                <DetailLine
                  label={t("delivery.common.plateNumber")}
                  value={liveVehicle.plateNumber ?? undefined}
                />
                <DetailLine
                  label={t("auth.vehicleCapacityKg")}
                  value={
                    liveVehicle.capacityKg == null ? undefined : String(liveVehicle.capacityKg)
                  }
                />
                <DetailLine
                  label={t("delivery.common.countryCode")}
                  value={liveVehicle.countryCode}
                />
                <DetailLine
                  label={t("delivery.admin.ownershipLabel")}
                  value={
                    liveVehicle.ownerType
                      ? `${t(`delivery.ownerTypes.${liveVehicle.ownerType}`)}${
                          liveVehicle.ownerName ? ` · ${liveVehicle.ownerName}` : ""
                        }`
                      : undefined
                  }
                />
              </dl>
            ) : (
              <Empty label={t("delivery.admin.noVehicle")} />
            )}
          </Section>

          <Section icon={MapPin} title={t("delivery.admin.serviceAreasTitle")}>
            {courier.serviceAreas.length === 0 ? (
              <Empty label={t("delivery.admin.noServiceAreas")} />
            ) : (
              <ul className="flex flex-wrap gap-1.5 px-4 py-4">
                {courier.serviceAreas.map((area) => (
                  <li key={area.id}>
                    <Badge tone="neutral">
                      {area.region}
                      {area.district ? ` · ${area.district}` : ""}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>

        <div className="grid gap-3">
          <Section icon={FileCheck2} title={t("delivery.admin.documentsTitle")}>
            <div className="px-4 pb-4">
              <DocumentChecklist checks={readiness.checks} t={t} />

              <p className="mt-4 text-[0.6875rem] font-medium tracking-wide text-muted-foreground uppercase">
                {t("delivery.admin.identityDocumentsTitle")}
              </p>
              <div className="mt-2 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {identitySlotViews(documents, t).map((slot) => (
                  <DocumentSlotCard key={slot.label} slot={slot} t={t} formatDate={formatDate} />
                ))}
              </div>

              {extraDocuments.length > 0 ? (
                <>
                  <p className="mt-4 text-[0.6875rem] font-medium tracking-wide text-muted-foreground uppercase">
                    {t("delivery.admin.otherDocumentsTitle")}
                  </p>
                  <div className="mt-2 grid gap-3 md:grid-cols-2">
                    {extraDocuments.map((slot) => (
                      <DocumentSlotCard
                        key={slot.label}
                        slot={slot}
                        t={t}
                        formatDate={formatDate}
                      />
                    ))}
                  </div>
                </>
              ) : null}
            </div>
          </Section>
        </div>
      </div>
    </div>
  );
}

function DecisionHistoryRow({
  entry,
  t,
  formatDate,
}: {
  entry: CourierDecisionEntry;
  t: ServerI18n["t"];
  formatDate: ServerI18n["formatDate"];
}) {
  const metadata =
    entry.metadata && typeof entry.metadata === "object"
      ? (entry.metadata as Record<string, unknown>)
      : null;
  const note =
    typeof metadata?.note === "string" && metadata.note.trim().length > 0 ? metadata.note : null;
  const actor = entry.actor
    ? entry.actor.name || entry.actor.email
    : t("delivery.admin.historyNoActor");
  const from = applicationStatusLabel(metadata?.previousStatus, t);
  const to = applicationStatusLabel(metadata?.newStatus, t);

  return (
    <li className="rounded-md border border-border bg-surface px-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium">
          {t(`delivery.admin.historyAction.${entry.action}`)}
        </span>
        <span className="text-[0.6875rem] text-muted-foreground tabular-nums">
          {formatDate(entry.createdAt)}
        </span>
      </div>
      {from && to && from !== to ? (
        <p className="mt-0.5 text-[0.6875rem] leading-4 text-muted-foreground">
          {from} → {to}
        </p>
      ) : null}
      <p className="mt-0.5 text-[0.6875rem] leading-4 text-muted-foreground">
        {actor}
        {note ? ` · ${note}` : ""}
      </p>
    </li>
  );
}

/**
 * A recorded status is only ever as trustworthy as the code that wrote it, and rows written before
 * a status was labelled have nothing to show. An unknown value returns null instead of a raw enum.
 */
function applicationStatusLabel(value: unknown, t: ServerI18n["t"]): string | null {
  const key =
    typeof value === "string"
      ? (APPLICATION_STATUS_LABEL_KEYS as Record<string, string | undefined>)[value]
      : undefined;
  return key ? t(key) : null;
}

async function CourierDetailSkeleton() {
  const { t } = await getServerI18n();
  return (
    <div role="status" aria-label={t("common.loading")} className="px-4 py-6 sm:px-6 lg:px-8">
      <Skeleton className="h-4 w-44" />
      <Skeleton className="mt-4 h-7 w-64 max-w-full" />
      <Skeleton className="mt-2 h-3.5 w-80 max-w-full" />
      <Skeleton className="mt-5 h-96 w-full rounded-xl" />
      <div className="mt-3 grid gap-3 xl:grid-cols-[0.85fr_1.15fr]">
        <Skeleton className="h-96 w-full rounded-xl" />
        <Skeleton className="h-96 w-full rounded-xl" />
      </div>
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
