import type { Metadata } from "next";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  CircleSlash,
  ClipboardCheck,
  FileCheck2,
  IdCard,
  Truck,
  Users,
  XCircle,
} from "lucide-react";
import { Suspense } from "react";

import { ActionForm } from "@/components/delivery/action-form";
import { ShipmentStatusBadge } from "@/components/delivery/shipment-status-badge";
import { Badge } from "@/components/ui/badge";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import type { FormState } from "@/features/identity/form-state";
import {
  adminReassignAction,
  expireAssignmentsAction,
  reviewCompanyApplicationAction,
  reviewCourierApplicationAction,
  reviewDocumentAction,
} from "@/features/delivery/actions";
import { IDENTITY_SLOTS } from "@/features/delivery/identity-rules";
import {
  ACCOUNT_STATUS_LABEL_KEYS,
  APPLICATION_STATUS_LABEL_KEYS,
  DOCUMENT_STATUS_LABEL_KEYS,
  VEHICLE_TYPE_LABEL_KEYS,
  documentStatusTone,
} from "@/features/delivery/status";
import {
  evaluateCourierApprovalDocuments,
  type DocumentCheck,
} from "@/server/delivery/document-policy";
import {
  getDeliveryOverview,
  listCourierDirectory,
  listDeliveryAudit,
  listDocumentQueue,
  listFailedShipments,
  listIdentityReviews,
  listPendingCompanyApplications,
  listPendingCourierApplications,
  listShipmentMonitor,
} from "@/server/delivery/queries";
import { requireAdmin } from "@/server/auth/guards";
import { getServerI18n, type ServerI18n } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.admin.title"),
    description: t("delivery.admin.intro"),
    robots: { index: false, follow: false },
  };
}

export default function AdminDeliveryPage() {
  return (
    <Suspense fallback={<AdminSkeleton />}>
      <AdminContent />
    </Suspense>
  );
}

async function AdminContent() {
  const { t, formatDate } = await getServerI18n();
  await requireAdmin();
  const [
    overview,
    courierQueue,
    companyQueue,
    documents,
    identityReviews,
    failed,
    monitor,
    audit,
    couriers,
  ] = await Promise.all([
    getDeliveryOverview(),
    listPendingCourierApplications(),
    listPendingCompanyApplications(),
    listDocumentQueue(),
    listIdentityReviews(),
    listFailedShipments(),
    listShipmentMonitor(),
    listDeliveryAudit(25),
    listCourierDirectory(),
  ]);

  const assignableCouriers = couriers.filter(
    (courier) => courier.status === "APPROVED" && courier.user.status === "ACTIVE",
  );

  return (
    <div className="px-4 py-6 sm:px-6 lg:px-8">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] sm:text-[1.75rem]">
            {t("delivery.admin.title")}
          </h1>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground sm:text-[0.8125rem]">
            {t("delivery.admin.intro")}
          </p>
        </div>
        <ActionForm
          action={expireAssignmentsAction}
          submitLabel={t("delivery.admin.expireOffers")}
          pendingLabel={t("delivery.common.saving")}
          variant="secondary"
          hideMessage
        />
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label={t("delivery.admin.kpiActive")} value={overview.activeShipments} />
        <Kpi label={t("delivery.admin.kpiDelivered")} value={overview.delivered} />
        <Kpi label={t("delivery.admin.kpiFailed")} value={overview.failed} />
        <Kpi
          label={t("delivery.admin.kpiPending")}
          value={overview.pendingCouriers + overview.pendingCompanies + overview.pendingDocuments}
        />
      </div>

      <div className="mt-3 grid items-start gap-3 lg:grid-cols-2">
        <Section
          icon={Users}
          title={t("delivery.admin.courierQueue", { count: courierQueue.length })}
        >
          {courierQueue.length === 0 ? (
            <Empty label={t("delivery.admin.emptyQueue")} />
          ) : (
            <ul className="divide-y divide-border">
              {courierQueue.map((application) => {
                const liveVehicle = application.courier.vehicles[0] ?? null;
                const readiness = evaluateCourierApprovalDocuments({
                  documents: application.documents,
                  vehicleType: liveVehicle?.type ?? null,
                  ownerType: liveVehicle?.ownerType ?? null,
                });
                const decisions = (
                  [
                    ["APPROVED", t("delivery.statuses.application.APPROVED")],
                    ["REJECTED", t("delivery.statuses.application.REJECTED")],
                    ["RESUBMISSION_REQUIRED", t("delivery.admin.resubmission")],
                  ] as const
                ).filter(([value]) => readiness.ready || value !== "APPROVED");

                return (
                  <li key={application.id} className="px-4 py-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-medium">{application.courier.legalName}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {application.courier.user.email} · {application.courier.phone}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {application.courier.region}
                          {application.courier.district ? `, ${application.courier.district}` : ""}
                        </p>
                        <p className="mt-1 text-[0.6875rem] text-muted-foreground">
                          {application.submittedAt
                            ? t("delivery.admin.submittedOn", {
                                date: formatDate(application.submittedAt),
                              })
                            : t("delivery.admin.notSubmitted")}
                        </p>
                        <CourierLicenceLine courier={application.courier} t={t} />
                        <CourierOwnershipLine vehicle={liveVehicle} t={t} />
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <Badge tone="neutral">
                          {t(APPLICATION_STATUS_LABEL_KEYS[application.status])}
                        </Badge>
                        <Badge tone={documentGateTone(readiness.nationalId)}>
                          {t("delivery.documentTypes.NATIONAL_ID")} ·{" "}
                          {documentGateState(readiness.nationalId, t)}
                        </Badge>
                      </div>
                    </div>

                    <DocumentChecklist checks={readiness.checks} t={t} />

                    {readiness.ready ? null : (
                      <p className="mt-2 flex items-start gap-1.5 text-[0.6875rem] text-muted-foreground">
                        <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden />
                        {t("delivery.documentGate.approvalLocked")}
                      </p>
                    )}

                    <div className="mt-3 flex flex-wrap gap-2">
                      <StatusAction
                        action={reviewCourierApplicationAction}
                        hidden={{ applicationId: application.id }}
                        decisionLabel={t("delivery.common.decision")}
                        noteLabel={t("delivery.common.note")}
                        pendingLabel={t("delivery.common.saving")}
                        id={`app-${application.id}`}
                        name="decision"
                        options={decisions}
                        submitLabel={t("delivery.common.save")}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Section>

        <div className="lg:col-span-2">
          <Section
            icon={IdCard}
            title={t("delivery.admin.identityQueue", { count: identityReviews.length })}
          >
            {identityReviews.length === 0 ? (
              <Empty label={t("delivery.admin.emptyQueue")} />
            ) : (
              <ul className="divide-y divide-border">
                {identityReviews.map((review) => (
                  <IdentityReviewRow
                    key={review.id}
                    review={review}
                    t={t}
                    formatDate={formatDate}
                  />
                ))}
              </ul>
            )}
          </Section>
        </div>

        <Section
          icon={Building2}
          title={t("delivery.admin.companyQueue", { count: companyQueue.length })}
        >
          {companyQueue.length === 0 ? (
            <Empty label={t("delivery.admin.emptyQueue")} />
          ) : (
            <ul className="divide-y divide-border">
              {companyQueue.map((company) => (
                <li key={company.id} className="px-4 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{company.name}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {company.registrationNumber} · {company.email}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {company.city}, {company.region}
                      </p>
                    </div>
                    <Badge tone="accent">{t(ACCOUNT_STATUS_LABEL_KEYS[company.status])}</Badge>
                  </div>
                  <div className="mt-3">
                    <StatusAction
                      action={reviewCompanyApplicationAction}
                      hidden={{ companyId: company.id }}
                      decisionLabel={t("delivery.common.decision")}
                      noteLabel={t("delivery.common.note")}
                      pendingLabel={t("delivery.common.saving")}
                      id={`company-${company.id}`}
                      name="decision"
                      options={[
                        ["APPROVED", t("delivery.statuses.account.APPROVED")],
                        ["REJECTED", t("delivery.statuses.account.REJECTED")],
                      ]}
                      submitLabel={t("delivery.common.save")}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section
          icon={FileCheck2}
          title={t("delivery.admin.documentQueue", { count: documents.length })}
        >
          {documents.length === 0 ? (
            <Empty label={t("delivery.admin.emptyQueue")} />
          ) : (
            <ul className="divide-y divide-border">
              {documents.map((document) => (
                <li key={document.id} className="px-4 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">
                        {t(`delivery.documentTypes.${document.type}`)}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {document.courierApplication?.courier.legalName ??
                          document.company?.name ??
                          "—"}
                      </p>
                      <p className="text-[0.6875rem] text-muted-foreground">
                        {formatDate(document.createdAt)} · {Math.ceil(document.byteSize / 1024)} KB
                      </p>
                      <ProvenanceBadges document={document} t={t} />
                    </div>
                    <a
                      href={`/api/delivery/documents/${document.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-6 items-center text-xs font-medium text-accent underline-offset-4 hover:underline"
                    >
                      {t("delivery.common.view")}
                    </a>
                  </div>
                  <div className="mt-3">
                    <StatusAction
                      action={reviewDocumentAction}
                      hidden={{ documentId: document.id }}
                      decisionLabel={t("delivery.common.decision")}
                      noteLabel={t("delivery.common.note")}
                      pendingLabel={t("delivery.common.saving")}
                      id={`document-${document.id}`}
                      name="decision"
                      options={[
                        ["APPROVED", t("delivery.statuses.document.APPROVED")],
                        ["REJECTED", t("delivery.statuses.document.REJECTED")],
                        ["RESUBMISSION_REQUIRED", t("delivery.admin.resubmission")],
                      ]}
                      submitLabel={t("delivery.common.save")}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section
          icon={AlertTriangle}
          title={t("delivery.admin.failedShipments", { count: failed.length })}
        >
          {failed.length === 0 ? (
            <Empty label={t("delivery.admin.noFailed")} />
          ) : (
            <ul className="divide-y divide-border">
              {failed.map((shipment) => (
                <li key={shipment.id} className="px-4 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-mono text-xs font-medium tabular-nums">
                      {shipment.shipmentNumber}
                    </p>
                    <ShipmentStatusBadge status={shipment.status} t={t} />
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {shipment.vendor.name} → {shipment.dropoffCity}
                  </p>
                  {shipment.failureReason ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {t(`delivery.reasons.${shipment.failureReason}`)}
                      {shipment.failureNote ? ` · ${shipment.failureNote}` : ""}
                    </p>
                  ) : null}
                  <ActionForm
                    action={adminReassignAction}
                    submitLabel={t("delivery.common.reassign")}
                    pendingLabel={t("delivery.common.saving")}
                    className="mt-3"
                  >
                    <input type="hidden" name="shipmentId" value={shipment.id} />
                    <Field
                      label={t("delivery.seller.chooseCourier")}
                      htmlFor={`reassign-${shipment.id}`}
                    >
                      <Select id={`reassign-${shipment.id}`} name="courierId" required>
                        <option value="">{t("delivery.seller.chooseCourierPlaceholder")}</option>
                        {assignableCouriers.map((courier) => (
                          <option key={courier.id} value={courier.id}>
                            {courier.legalName} · {courier.region}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  </ActionForm>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>

      <div className="mt-3 grid items-start gap-3 lg:grid-cols-[1.1fr_0.9fr]">
        <Section icon={Truck} title={t("delivery.admin.monitor", { count: monitor.length })}>
          {monitor.length === 0 ? (
            <Empty label={t("delivery.admin.noShipments")} />
          ) : (
            <ul className="divide-y divide-border">
              {monitor.slice(0, 20).map((shipment) => (
                <li
                  key={shipment.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="font-mono text-xs font-medium tabular-nums">
                      {shipment.shipmentNumber}
                    </p>
                    <p className="text-[0.6875rem] text-muted-foreground">
                      {shipment.vendor.name} · {shipment.dropoffCity}
                    </p>
                  </div>
                  <ShipmentStatusBadge status={shipment.status} t={t} />
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section icon={ClipboardCheck} title={t("delivery.admin.audit", { count: audit.length })}>
          {audit.length === 0 ? (
            <Empty label={t("delivery.admin.noAudit")} />
          ) : (
            <ul className="divide-y divide-border">
              {audit.map((event) => (
                <li key={event.id} className="px-4 py-3">
                  <p className="text-xs font-medium [overflow-wrap:anywhere]">{event.action}</p>
                  <p className="mt-0.5 text-[0.6875rem] text-muted-foreground">
                    {event.actor?.name ?? "—"} · {formatDate(event.createdAt)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </div>
  );
}

function Section({
  icon: Icon,
  title,
  children,
}: {
  icon: typeof Truck;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-surface">
      <div className="flex items-center gap-2 border-b border-border px-4 py-3.5">
        <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
        <h2 className="text-[0.8125rem] font-semibold">{title}</h2>
      </div>
      {children}
    </section>
  );
}

function Empty({ label }: { label: string }) {
  return <p className="px-4 py-8 text-center text-xs text-muted-foreground">{label}</p>;
}

type IdentityReview = Awaited<ReturnType<typeof listIdentityReviews>>[number];
type IdentityReviewDocument = IdentityReview["documents"][number];

interface IdentitySlotView {
  labelKey: string;
  hintKey: string;
  latest: IdentityReviewDocument | null;
  previous: IdentityReviewDocument[];
}

/**
 * Newest capture per slot plus the earlier attempts, so a resubmission never
 * hides the history an administrator already annotated.
 */
function identitySlotViews(documents: readonly IdentityReviewDocument[]): IdentitySlotView[] {
  return IDENTITY_SLOTS.map((slot) => {
    const rows = documents.filter((document) => document.type === slot.type);
    return {
      labelKey: slot.labelKey,
      hintKey: slot.hintKey,
      latest: rows.length > 0 ? (rows[rows.length - 1] ?? null) : null,
      previous: rows.slice(0, -1),
    };
  });
}

function IdentityReviewRow({
  review,
  t,
  formatDate,
}: {
  review: IdentityReview;
  t: ServerI18n["t"];
  formatDate: ServerI18n["formatDate"];
}) {
  const slots = identitySlotViews(review.documents);
  const liveVehicle = review.courier.vehicles[0] ?? null;
  const vehicle = liveVehicle?.type;

  return (
    <li className="px-4 py-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium">{review.courier.legalName}</p>
          <p className="truncate text-xs text-muted-foreground">
            {review.courier.user.email} · {review.courier.phone}
          </p>
          <p className="text-xs text-muted-foreground">
            {review.courier.region}
            {review.courier.district ? `, ${review.courier.district}` : ""}
            {vehicle ? ` · ${t(VEHICLE_TYPE_LABEL_KEYS[vehicle])}` : ""}
          </p>
          {review.courier.residentialAddress ? (
            <p className="text-xs text-muted-foreground">
              {t("delivery.common.address")} · {review.courier.residentialAddress}
            </p>
          ) : null}
          <CourierLicenceLine courier={review.courier} t={t} />
          <CourierOwnershipLine vehicle={liveVehicle} t={t} />
          <p className="mt-1 text-[0.6875rem] text-muted-foreground">
            {review.submittedAt
              ? t("delivery.admin.submittedOn", { date: formatDate(review.submittedAt) })
              : t("delivery.admin.notSubmitted")}
          </p>
        </div>
        <Badge tone="neutral">{t(APPLICATION_STATUS_LABEL_KEYS[review.status])}</Badge>
      </div>

      {review.reviewNote ? (
        <p className="mt-2 text-[0.6875rem] text-muted-foreground">
          {t("delivery.identity.applicationNote")} · {review.reviewNote}
        </p>
      ) : null}

      <div className="mt-3 grid gap-3 md:grid-cols-3">
        {slots.map((slot) => (
          <IdentitySlotCard
            key={slot.labelKey}
            slot={slot}
            label={t(slot.labelKey)}
            hint={t(slot.hintKey)}
            t={t}
            formatDate={formatDate}
          />
        ))}
      </div>
    </li>
  );
}

function IdentitySlotCard({
  slot,
  label,
  hint,
  t,
  formatDate,
}: {
  slot: IdentitySlotView;
  label: string;
  hint: string;
  t: ServerI18n["t"];
  formatDate: ServerI18n["formatDate"];
}) {
  const document = slot.latest;

  return (
    <div className="rounded-xl border border-border bg-background p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="text-xs font-medium">{label}</p>
        {document ? (
          <Badge tone={documentStatusTone(document.status)}>
            {t(DOCUMENT_STATUS_LABEL_KEYS[document.status])}
          </Badge>
        ) : (
          <Badge tone="neutral">{t("delivery.identity.notCaptured")}</Badge>
        )}
      </div>
      <p className="mt-0.5 text-[0.6875rem] leading-5 text-muted-foreground">{hint}</p>

      {document ? (
        <>
          {document.contentType === "application/pdf" ? (
            <a
              href={`/api/delivery/documents/${document.id}`}
              target="_blank"
              rel="noreferrer"
              className="mt-2 block rounded-lg border border-dashed border-border px-3 py-6 text-center text-xs font-medium text-accent underline-offset-4 hover:underline"
            >
              {t("delivery.identity.openPdf")}
            </a>
          ) : (
            /* eslint-disable-next-line @next/next/no-img-element -- the private document route is not optimizable by next/image */
            <img
              src={`/api/delivery/documents/${document.id}`}
              alt={label}
              loading="lazy"
              className="mt-2 max-h-64 w-full rounded-lg border border-border bg-surface object-contain"
            />
          )}
          <p className="mt-1.5 text-[0.6875rem] text-muted-foreground">
            {formatDate(document.createdAt)} · {Math.ceil(document.byteSize / 1024)} KB
          </p>
          <ProvenanceBadges document={document} t={t} />
          {document.reviewNote ? (
            <p className="mt-1 text-[0.6875rem] text-muted-foreground">{document.reviewNote}</p>
          ) : null}

          {document.status === "PENDING" ? (
            <div className="mt-3">
              <StatusAction
                action={reviewDocumentAction}
                hidden={{ documentId: document.id }}
                decisionLabel={t("delivery.common.decision")}
                noteLabel={t("delivery.identity.noteLabel")}
                pendingLabel={t("delivery.common.saving")}
                id={`identity-${document.id}`}
                name="decision"
                options={[
                  ["APPROVED", t("delivery.statuses.document.APPROVED")],
                  ["REJECTED", t("delivery.statuses.document.REJECTED")],
                  ["RESUBMISSION_REQUIRED", t("delivery.admin.resubmission")],
                ]}
                submitLabel={t("delivery.identity.recordDecision")}
              />
            </div>
          ) : (
            <div className="mt-3">
              <a
                href={`/api/delivery/documents/${document.id}`}
                target="_blank"
                rel="noreferrer"
                className="text-[0.6875rem] font-medium text-accent underline-offset-4 hover:underline"
              >
                {t("delivery.common.view")}
              </a>
            </div>
          )}

          {slot.previous.length > 0 ? (
            <ul className="mt-3 space-y-1 border-t border-border pt-2">
              {slot.previous.map((prior) => (
                <li key={prior.id} className="text-[0.6875rem] text-muted-foreground">
                  {formatDate(prior.createdAt)} ·{" "}
                  <span className="font-medium text-foreground">
                    {t("delivery.identity.superseded")}
                  </span>{" "}
                  ·{" "}
                  {t("delivery.identity.earlierDecision", {
                    status: t(DOCUMENT_STATUS_LABEL_KEYS[prior.status]),
                  })}
                  {prior.reviewNote ? ` · ${prior.reviewNote}` : ""}
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : (
        <p className="mt-4 text-[0.6875rem] text-muted-foreground">
          {t("delivery.identity.awaitingCapture")}
        </p>
      )}
    </div>
  );
}

function Kpi({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border border-border bg-surface p-4">
      <p className="font-mono text-[0.625rem] font-medium tracking-[0.08em] text-muted-foreground uppercase">
        {label}
      </p>
      <p className="mt-2 font-display text-[1.75rem] leading-none font-semibold tracking-[-0.03em]">
        {value}
      </p>
    </div>
  );
}

/**
 * Where the capture physically came from. A missing pair is a pre-provenance row: the badges stay
 * silent rather than guessing, so an old upload is never dressed in a live-camera claim.
 */
function ProvenanceBadges({
  document,
  t,
}: {
  document: { captureMethod: string | null; captureSurface: string | null };
  t: ServerI18n["t"];
}) {
  if (!document.captureMethod && !document.captureSurface) return null;

  return (
    <span className="mt-1.5 flex flex-wrap gap-1">
      {document.captureMethod ? (
        <Badge tone="neutral">{t(`delivery.captureMethods.${document.captureMethod}`)}</Badge>
      ) : null}
      {document.captureSurface ? (
        <Badge tone="neutral">{t(`delivery.captureSurfaces.${document.captureSurface}`)}</Badge>
      ) : null}
    </span>
  );
}

function CourierLicenceLine({
  courier,
  t,
}: {
  courier: { licenceNumber: string | null; licenceClass: string | null };
  t: ServerI18n["t"];
}) {
  if (!courier.licenceNumber && !courier.licenceClass) return null;

  return (
    <p className="text-xs text-muted-foreground">
      {t("delivery.admin.licenceLabel")} ·{" "}
      <span className="font-mono text-[0.6875rem]">
        {courier.licenceNumber ?? "—"}
        {courier.licenceClass ? ` (${courier.licenceClass})` : ""}
      </span>
    </p>
  );
}

function CourierOwnershipLine({
  vehicle,
  t,
}: {
  vehicle: { ownerType: string | null; ownerName: string | null } | null;
  t: ServerI18n["t"];
}) {
  if (!vehicle?.ownerType) return null;

  return (
    <p className="text-xs text-muted-foreground">
      {t("delivery.admin.ownershipLabel")} · {t(`delivery.ownerTypes.${vehicle.ownerType}`)}
      {vehicle.ownerName ? ` · ${vehicle.ownerName}` : ""}
    </p>
  );
}

/** `delivery.statuses.document.*` covers every non-missing outcome verbatim. */
function documentGateState(check: DocumentCheck, t: ServerI18n["t"]): string {
  if (!check.mandatory) return t("delivery.documentGate.notRequired");
  if (check.outcome === "MISSING") return t("delivery.documentGate.missing");
  return t(`delivery.statuses.document.${check.outcome}`);
}

function documentGateTone(check: DocumentCheck): "success" | "danger" | "neutral" {
  if (!check.mandatory) return "neutral";
  return check.outcome === "SATISFIED" ? "success" : "danger";
}

function DocumentChecklist({
  checks,
  t,
}: {
  checks: readonly DocumentCheck[];
  t: ServerI18n["t"];
}) {
  return (
    <div className="mt-3 rounded-xl border border-border bg-surface/60 p-3">
      <p className="text-[0.6875rem] font-medium tracking-wide text-muted-foreground uppercase">
        {t("delivery.documentGate.checklist")}
      </p>
      <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
        {checks.map((check) => {
          const Icon = !check.mandatory
            ? CircleSlash
            : check.outcome === "SATISFIED"
              ? CheckCircle2
              : XCircle;

          return (
            <li key={check.type} className="flex min-w-0 items-center gap-2 text-xs">
              <Icon
                className={
                  check.mandatory && check.outcome === "SATISFIED"
                    ? "size-3.5 shrink-0 text-success"
                    : check.mandatory
                      ? "size-3.5 shrink-0 text-danger"
                      : "size-3.5 shrink-0 text-muted-foreground"
                }
                aria-hidden
              />
              <span className="min-w-0 truncate">{t(`delivery.documentTypes.${check.type}`)}</span>
              <Badge tone={documentGateTone(check)} className="ml-auto shrink-0">
                {documentGateState(check, t)}
              </Badge>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function StatusAction({
  action,
  hidden,
  decisionLabel,
  noteLabel,
  pendingLabel,
  id,
  name,
  options,
  submitLabel,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  hidden: Record<string, string>;
  decisionLabel: string;
  noteLabel: string;
  pendingLabel: string;
  id: string;
  name: string;
  options: readonly (readonly [string, string])[];
  submitLabel: string;
}) {
  return (
    <ActionForm action={action} submitLabel={submitLabel} pendingLabel={pendingLabel}>
      {Object.entries(hidden).map(([key, value]) => (
        <input key={key} type="hidden" name={key} value={value} />
      ))}
      <Field label={decisionLabel} htmlFor={id}>
        <Select id={id} name={name} required>
          {options.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={noteLabel} htmlFor={`${id}-note`}>
        <Input id={`${id}-note`} name="note" maxLength={1000} />
      </Field>
    </ActionForm>
  );
}

async function AdminSkeleton() {
  const { t } = await getServerI18n();
  return (
    <div role="status" aria-label={t("common.loading")} className="px-4 py-6 sm:px-6 lg:px-8">
      <Skeleton className="h-7 w-56" />
      <Skeleton className="mt-2 h-3.5 w-80 max-w-full" />
      <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-24 w-full rounded-xl" />
        ))}
      </div>
      <Skeleton className="mt-3 h-80 w-full rounded-xl" />
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
