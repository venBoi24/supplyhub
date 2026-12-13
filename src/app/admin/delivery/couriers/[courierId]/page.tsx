import type { Metadata } from "next";
import { ClipboardCheck, FileCheck2, IdCard, MapPin, Truck } from "lucide-react";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { reviewCourierApplicationAction } from "@/features/delivery/actions";
import {
  ACCOUNT_STATUS_LABEL_KEYS,
  APPLICATION_STATUS_LABEL_KEYS,
  AVAILABILITY_LABEL_KEYS,
  VEHICLE_TYPE_LABEL_KEYS,
  accountStatusTone,
} from "@/features/delivery/status";
import { requireAdmin } from "@/server/auth/guards";
import { evaluateCourierApprovalDocuments } from "@/server/delivery/document-policy";
import { loadAdminCourierApplication } from "@/server/delivery/queries";
import { getServerI18n } from "@/i18n/server";

import { DocumentSlotCard, documentTypeViews, identitySlotViews } from "../../_ui/documents";
import {
  BackLink,
  DetailLine,
  DocumentChecklist,
  Empty,
  Section,
  StatusAction,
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

  const application = courier.applications[0] ?? null;
  const documents = application?.documents ?? [];
  const liveVehicle = courier.vehicles[0] ?? null;
  const readiness = evaluateCourierApprovalDocuments({
    documents,
    vehicleType: liveVehicle?.type ?? null,
    ownerType: liveVehicle?.ownerType ?? null,
    selfieSkipped: Boolean(courier.verificationSkippedAt),
  });
  const sellerName = courier.vendor?.companyName || courier.vendor?.name || null;
  const extraDocuments = documentTypeViews(documents, t);
  const decisions = (
    [
      ["APPROVED", t("delivery.statuses.application.APPROVED")],
      ["REJECTED", t("delivery.statuses.application.REJECTED")],
      ["RESUBMISSION_REQUIRED", t("delivery.admin.resubmission")],
    ] as const
  ).filter(([value]) => readiness.ready || value !== "APPROVED");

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
          <Badge tone="neutral">
            {application
              ? t(APPLICATION_STATUS_LABEL_KEYS[application.status])
              : t("delivery.admin.notSubmitted")}
          </Badge>
          <Badge tone={accountStatusTone(courier.status)}>
            {t(ACCOUNT_STATUS_LABEL_KEYS[courier.status])}
          </Badge>
          <Badge tone={courier.registrationSource === "SELLER_MANAGED" ? "clay" : "neutral"}>
            {t(`delivery.admin.source.${courier.registrationSource}`)}
          </Badge>
        </div>
      </div>

      <div className="mt-5 grid items-start gap-3 xl:grid-cols-[0.85fr_1.15fr]">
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

          <Section icon={ClipboardCheck} title={t("delivery.admin.applicationTitle")}>
            <div className="px-4 py-1">
              <dl>
                <DetailLine
                  label={t("delivery.common.status")}
                  value={
                    application
                      ? t(APPLICATION_STATUS_LABEL_KEYS[application.status])
                      : t("delivery.admin.notSubmitted")
                  }
                />
                <DetailLine
                  label={t("delivery.admin.submittedLabel")}
                  value={
                    application?.submittedAt
                      ? formatDate(application.submittedAt)
                      : t("delivery.admin.notSubmitted")
                  }
                />
                <DetailLine
                  label={t("delivery.admin.resubmissionsLabel")}
                  value={application ? String(application.resubmissionCount) : undefined}
                />
                <DetailLine
                  label={t("delivery.courier.reviewerNote")}
                  value={application?.reviewNote ?? undefined}
                />
                <DetailLine
                  label={t("delivery.admin.rejectionReason")}
                  value={application?.rejectionReason ?? undefined}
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
              </dl>

              {!application || application.status === "DRAFT" ? (
                <p className="mt-3 rounded-lg border border-border bg-surface-muted px-3 py-2 text-[0.6875rem] leading-5 text-muted-foreground">
                  {t("delivery.admin.notSubmittedHint")}
                </p>
              ) : (
                <div className="mt-3 pb-4">
                  {readiness.ready ? null : (
                    <p className="mb-3 text-[0.6875rem] leading-5 text-muted-foreground">
                      {t("delivery.documentGate.approvalLocked")}
                    </p>
                  )}
                  <StatusAction
                    action={reviewCourierApplicationAction}
                    hidden={{ applicationId: application.id }}
                    decisionLabel={t("delivery.common.decision")}
                    noteLabel={t("delivery.common.note")}
                    pendingLabel={t("delivery.common.saving")}
                    id={`application-${application.id}`}
                    name="decision"
                    options={decisions}
                    submitLabel={t("delivery.common.save")}
                  />
                </div>
              )}
            </div>
          </Section>
        </div>
      </div>
    </div>
  );
}

async function CourierDetailSkeleton() {
  const { t } = await getServerI18n();
  return (
    <div role="status" aria-label={t("common.loading")} className="px-4 py-6 sm:px-6 lg:px-8">
      <Skeleton className="h-4 w-44" />
      <Skeleton className="mt-4 h-7 w-64 max-w-full" />
      <Skeleton className="mt-2 h-3.5 w-80 max-w-full" />
      <div className="mt-5 grid gap-3 xl:grid-cols-[0.85fr_1.15fr]">
        <Skeleton className="h-96 w-full rounded-xl" />
        <Skeleton className="h-96 w-full rounded-xl" />
      </div>
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
