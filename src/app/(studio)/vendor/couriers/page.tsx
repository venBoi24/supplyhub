import type { Metadata } from "next";
import { ArrowLeft, FileImage, MapPin, Truck, UserPlus, Users } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { ActionForm } from "@/components/delivery/action-form";
import { StudioPageHead } from "@/components/vendor/studio-page-head";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  cancelManagedDriverAccountAction,
  removeManagedCourierAssociationAction,
  resendDriverActivationAction,
  setManagedCourierAvailabilityAction,
  setManagedCourierStatusAction,
  updateManagedCourierAreaAction,
} from "@/features/delivery/actions";
import { listVendorCourierAssignments, listVendorCouriers } from "@/server/delivery/queries";
import { evaluateSellerManagedApprovalDocuments } from "@/server/delivery/document-policy";
import { requireApprovedVendor } from "@/server/auth/guards";
import { getServerI18n } from "@/i18n/server";
import {
  ACCOUNT_STATUS_LABEL_KEYS,
  ASSIGNMENT_STATUS_LABEL_KEYS,
  AVAILABILITY_LABEL_KEYS,
  DOCUMENT_STATUS_LABEL_KEYS,
  LINK_STATUS_LABEL_KEYS,
  SHIPMENT_STATUS_LABEL_KEYS,
  SHIPMENT_STATUS_TONES,
  accountStatusTone,
  assignmentStatusTone,
  documentStatusTone,
  linkStatusTone,
} from "@/features/delivery/status";
import {
  courierApplicationLifecycle,
  courierLifecycleLabelKey,
  courierLifecycleTone,
} from "@/features/delivery/courier-status";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.seller.couriersTitle"),
    description: t("delivery.seller.couriersIntro"),
    robots: { index: false, follow: false },
  };
}

export default function VendorCouriersPage() {
  return (
    <Suspense fallback={<CouriersSkeleton />}>
      <CouriersContent />
    </Suspense>
  );
}

async function CouriersContent() {
  const [{ t, formatDate }, { vendorId }] = await Promise.all([
    getServerI18n(),
    requireApprovedVendor("/vendor/couriers"),
  ]);
  const [couriers, assignments] = await Promise.all([
    listVendorCouriers(vendorId),
    listVendorCourierAssignments(vendorId),
  ]);

  const coverage = Array.from(
    couriers
      .reduce((map, courier) => {
        const key = `${courier.region}|${courier.district}`;
        const entry = map.get(key) ?? {
          region: courier.region,
          district: courier.district,
          total: 0,
          approved: 0,
        };
        entry.total += 1;
        if (courier.status === "APPROVED") entry.approved += 1;
        map.set(key, entry);
        return map;
      }, new Map<string, { region: string; district: string; total: number; approved: number }>())
      .values(),
  ).sort((a, b) => a.region.localeCompare(b.region) || a.district.localeCompare(b.district));

  const stats = {
    total: couriers.length,
    active: couriers.filter((courier) => courier.status === "APPROVED").length,
    pendingActivation: couriers.filter(
      (courier) => courier.vendorLinks[0]?.status === "PENDING_ACTIVATION",
    ).length,
    pendingApprovals: couriers.filter((courier) => courier.status === "PENDING").length,
    rejected: couriers.filter((courier) => courier.status === "REJECTED").length,
  };

  return (
    <>
      <Link
        href="/vendor/deliveries"
        className="mb-4 inline-flex items-center gap-1.5 rounded-sm text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none"
      >
        <ArrowLeft className="size-3.5" aria-hidden="true" />
        {t("delivery.seller.title")}
      </Link>

      <StudioPageHead
        title={t("delivery.seller.couriersTitle")}
        description={t("delivery.seller.couriersIntro")}
        action={
          <Button asChild size="sm">
            <Link href="/vendor/couriers/new">
              <UserPlus className="size-4" aria-hidden="true" />
              {t("delivery.seller.addDriver")}
            </Link>
          </Button>
        }
      />

      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Kpi label={t("delivery.seller.couriersStatsTotal")} value={stats.total} />
        <Kpi label={t("delivery.seller.couriersStatsActive")} value={stats.active} />
        <Kpi
          label={t("delivery.seller.couriersStatsPendingActivation")}
          value={stats.pendingActivation}
        />
        <Kpi
          label={t("delivery.seller.couriersStatsPendingApproval")}
          value={stats.pendingApprovals}
        />
        <Kpi label={t("delivery.seller.couriersStatsRejected")} value={stats.rejected} />
      </div>

      <section className="mt-4 overflow-hidden rounded-xl border border-border bg-surface">
        <div className="flex items-center gap-2 border-b border-border px-4 py-3.5">
          <Users className="size-4 text-muted-foreground" aria-hidden="true" />
          <h2 className="text-[0.8125rem] font-semibold">
            {t("delivery.seller.courierCount", { count: couriers.length })}
          </h2>
        </div>

        {couriers.length === 0 ? (
          <div className="px-4 py-8">
            <EmptyState
              title={t("delivery.seller.noCouriersTitle")}
              description={t("delivery.seller.noCouriersBody")}
              className="border-0 bg-transparent px-0 py-0"
            />
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {couriers.map((courier) => {
              const application = courier.applications[0] ?? null;
              const lifecycle = courierApplicationLifecycle(courier.status, application?.status);
              const documents = application?.documents ?? [];
              const selfie = documents.find((document) => document.type === "SELFIE") ?? null;
              const readiness = evaluateSellerManagedApprovalDocuments({ documents });
              const submittedDocs = readiness.checks.filter(
                (check) => check.outcome === "SATISFIED" || check.outcome === "PENDING",
              ).length;
              const link = courier.vendorLinks[0] ?? null;
              const isPendingActivation = link?.status === "PENDING_ACTIVATION";
              const isOwned = courier.vendorId === vendorId;
              return (
                <li key={courier.id} className="px-4 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex min-w-0 items-start gap-3">
                      {selfie ? (
                        /* eslint-disable-next-line @next/next/no-img-element -- the private document route is not optimizable by next/image */
                        <img
                          src={`/api/delivery/documents/${selfie.id}`}
                          alt={t("delivery.documentTypes.SELFIE")}
                          width={44}
                          height={44}
                          loading="lazy"
                          className="size-11 shrink-0 rounded-lg border border-border object-cover"
                        />
                      ) : (
                        <span
                          aria-hidden="true"
                          className="grid size-11 shrink-0 place-items-center rounded-lg bg-surface-muted text-muted-foreground"
                        >
                          <Users className="size-4" />
                        </span>
                      )}
                      <div className="min-w-0">
                        <p className="text-sm font-medium">{courier.legalName}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {courier.user.email} · {courier.phone}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {courier.region}
                          {courier.district ? `, ${courier.district}` : ""}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={accountStatusTone(courier.status)}>
                        {t(ACCOUNT_STATUS_LABEL_KEYS[courier.status])}
                      </Badge>
                      <Badge tone="neutral">{t("delivery.courier.managed")}</Badge>
                      {link ? (
                        <Badge tone={linkStatusTone(link.status)}>
                          {t(LINK_STATUS_LABEL_KEYS[link.status])}
                        </Badge>
                      ) : null}
                      <Badge tone="neutral">
                        {t(AVAILABILITY_LABEL_KEYS[courier.availability])}
                      </Badge>
                    </div>
                  </div>

                  <p className="mt-2 text-xs text-muted-foreground">
                    <span className="font-medium">{t("auth.nationalIdNumber")}:</span>{" "}
                    {courier.nationalIdNumber || t("delivery.seller.noDocuments")}
                    {courier.identityConfirmedAt ? (
                      <span>
                        {" · "}
                        {t("delivery.seller.identityConfirmedOn", {
                          date: formatDate(courier.identityConfirmedAt),
                        })}
                      </span>
                    ) : (
                      <span> · {t("delivery.seller.identityAwaiting")}</span>
                    )}
                  </p>

                  {application ? (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="text-muted-foreground">
                        {t("delivery.seller.applicationStatusLabel")}
                      </span>
                      <Badge tone={courierLifecycleTone(lifecycle)}>
                        {t(courierLifecycleLabelKey(lifecycle, courier.registrationSource))}
                      </Badge>
                    </div>
                  ) : null}

                  <p className="mt-1 text-[0.6875rem] text-muted-foreground">
                    {t("delivery.seller.verificationProgress", {
                      submitted: submittedDocs,
                      total: readiness.checks.length,
                    })}
                  </p>

                  {application?.rejectionReason ? (
                    <p className="mt-2 text-xs leading-5 text-muted-foreground">
                      <span className="font-medium">{t("delivery.common.reason")}:</span>{" "}
                      {application.rejectionReason}
                    </p>
                  ) : application?.reviewNote ? (
                    <p className="mt-2 text-xs leading-5 text-muted-foreground">
                      {application.reviewNote}
                    </p>
                  ) : null}

                  {link ? (
                    <p className="mt-2 text-[0.6875rem] text-muted-foreground">
                      {t("delivery.seller.linkCreatedBy", {
                        name: link.createdBy?.name || link.createdBy?.email || "—",
                      })}
                      {link.createdAt
                        ? ` · ${t("delivery.seller.addedOn", { date: formatDate(link.createdAt) })}`
                        : ""}
                      {link.acceptedAt
                        ? ` · ${t("delivery.seller.linkAcceptedOn", {
                            date: formatDate(link.acceptedAt),
                          })}`
                        : ""}
                    </p>
                  ) : null}

                  <div className="mt-3 border-t border-border pt-3">
                    <div className="flex items-center gap-2">
                      <FileImage className="size-4 text-muted-foreground" aria-hidden="true" />
                      <h3 className="text-xs font-semibold">
                        {t("delivery.seller.documentsTitle")}
                      </h3>
                    </div>
                    {documents.length === 0 ? (
                      <p className="mt-2 text-xs text-muted-foreground">
                        {t("delivery.seller.noDocuments")}
                      </p>
                    ) : (
                      <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
                        {documents.map((document) => (
                          <li
                            key={document.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-2.5 py-1.5"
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
                              <p className="text-[0.6875rem] text-muted-foreground">
                                {t("delivery.seller.viewDocument")}
                              </p>
                            </div>
                            <Badge tone={documentStatusTone(document.status)}>
                              {t(DOCUMENT_STATUS_LABEL_KEYS[document.status])}
                            </Badge>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="mt-3 border-t border-border pt-3">
                    <h3 className="text-xs font-semibold">
                      {t("delivery.seller.deliveryHistoryTitle")}
                    </h3>
                    {courier.assignments.length === 0 ? (
                      <p className="mt-2 text-xs text-muted-foreground">
                        {t("delivery.seller.deliveryHistoryEmpty")}
                      </p>
                    ) : (
                      <>
                        <p className="mt-1 text-[0.6875rem] text-muted-foreground">
                          {t("delivery.seller.deliveryCount", {
                            count: courier._count.assignments,
                          })}
                        </p>
                        <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
                          {courier.assignments.slice(0, 3).map((assignment) => (
                            <li
                              key={assignment.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-2.5 py-1.5"
                            >
                              <Link
                                href={`/vendor/deliveries/${assignment.shipment.id}`}
                                className="font-mono text-xs font-medium tabular-nums underline-offset-4 hover:underline"
                              >
                                {assignment.shipment.shipmentNumber}
                              </Link>
                              <Badge tone={SHIPMENT_STATUS_TONES[assignment.shipment.status]}>
                                {t(SHIPMENT_STATUS_LABEL_KEYS[assignment.shipment.status])}
                              </Badge>
                            </li>
                          ))}
                        </ul>
                      </>
                    )}
                  </div>

                  {isPendingActivation ? (
                    <div className="mt-3 border-t border-border pt-3">
                      <div className="flex items-center gap-2">
                        <UserPlus className="size-4 text-muted-foreground" aria-hidden="true" />
                        <h3 className="text-xs font-semibold">
                          {t("delivery.seller.activationTitle")}
                        </h3>
                      </div>
                      <p className="mt-2 text-xs leading-5 text-muted-foreground">
                        {t("delivery.seller.activationPending")}
                      </p>
                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        <ActionForm
                          action={resendDriverActivationAction}
                          submitLabel={t("delivery.seller.activationResend")}
                          pendingLabel={t("delivery.common.saving")}
                          variant="secondary"
                        >
                          <input type="hidden" name="courierId" value={courier.id} />
                        </ActionForm>
                        <ActionForm
                          action={cancelManagedDriverAccountAction}
                          submitLabel={t("delivery.seller.activationCancel")}
                          pendingLabel={t("delivery.common.saving")}
                          variant="ghost"
                        >
                          <input type="hidden" name="courierId" value={courier.id} />
                          <Field
                            label={t("delivery.common.reason")}
                            htmlFor={`cancel-reason-${courier.id}`}
                            hint={t("delivery.seller.activationCancelHint")}
                          >
                            <Input
                              id={`cancel-reason-${courier.id}`}
                              name="reason"
                              maxLength={500}
                            />
                          </Field>
                        </ActionForm>
                      </div>
                    </div>
                  ) : isOwned ? (
                    <>
                      <div className="mt-3 grid gap-3 border-t border-border pt-3 sm:grid-cols-2">
                        <ActionForm
                          action={setManagedCourierStatusAction}
                          submitLabel={t("delivery.common.save")}
                          pendingLabel={t("delivery.common.saving")}
                          variant="secondary"
                        >
                          <input type="hidden" name="courierId" value={courier.id} />
                          <Field
                            label={t("delivery.common.status")}
                            htmlFor={`status-${courier.id}`}
                          >
                            <Select
                              id={`status-${courier.id}`}
                              name="status"
                              defaultValue={courier.status}
                            >
                              <option value="APPROVED">
                                {t("delivery.statuses.account.APPROVED")}
                              </option>
                              <option value="REJECTED">
                                {t("delivery.statuses.account.REJECTED")}
                              </option>
                              <option value="SUSPENDED">
                                {t("delivery.statuses.account.SUSPENDED")}
                              </option>
                              <option value="DEACTIVATED">
                                {t("delivery.statuses.account.DEACTIVATED")}
                              </option>
                            </Select>
                          </Field>
                          <Field
                            label={t("delivery.seller.decisionNoteLabel")}
                            htmlFor={`note-${courier.id}`}
                            hint={t("delivery.seller.decisionNoteHint")}
                          >
                            <Input id={`note-${courier.id}`} name="note" maxLength={500} />
                          </Field>
                        </ActionForm>

                        <ActionForm
                          action={updateManagedCourierAreaAction}
                          submitLabel={t("delivery.seller.updateArea")}
                          pendingLabel={t("delivery.common.saving")}
                          variant="secondary"
                        >
                          <input type="hidden" name="courierId" value={courier.id} />
                          <div className="grid grid-cols-2 gap-2">
                            <Field
                              label={t("delivery.common.region")}
                              htmlFor={`region-${courier.id}`}
                            >
                              <Input
                                id={`region-${courier.id}`}
                                name="region"
                                defaultValue={courier.region}
                                required
                              />
                            </Field>
                            <Field
                              label={t("delivery.common.district")}
                              htmlFor={`district-${courier.id}`}
                            >
                              <Input
                                id={`district-${courier.id}`}
                                name="district"
                                defaultValue={courier.district}
                                required
                              />
                            </Field>
                          </div>
                        </ActionForm>
                      </div>

                      <div className="mt-3 flex flex-wrap items-end gap-3 border-t border-border pt-3">
                        <ActionForm
                          action={setManagedCourierAvailabilityAction}
                          submitLabel={t("delivery.common.update")}
                          pendingLabel={t("delivery.common.saving")}
                          variant="ghost"
                          className="flex-1"
                        >
                          <input type="hidden" name="courierId" value={courier.id} />
                          <Field
                            label={t("delivery.common.availability")}
                            htmlFor={`availability-${courier.id}`}
                          >
                            <Select
                              id={`availability-${courier.id}`}
                              name="availability"
                              defaultValue={courier.availability}
                            >
                              <option value="OFFLINE">
                                {t("delivery.statuses.availability.OFFLINE")}
                              </option>
                              <option value="ONLINE">
                                {t("delivery.statuses.availability.ONLINE")}
                              </option>
                              <option value="ON_DELIVERY">
                                {t("delivery.statuses.availability.ON_DELIVERY")}
                              </option>
                            </Select>
                          </Field>
                        </ActionForm>
                        <p className="pb-3 text-[0.6875rem] text-muted-foreground">
                          {t("delivery.seller.addedOn", { date: formatDate(courier.createdAt) })}
                        </p>
                      </div>

                      <div className="mt-3 border-t border-border pt-3">
                        <p className="text-[0.6875rem] leading-5 text-muted-foreground">
                          {t("delivery.seller.removeAssociationHint")}
                        </p>
                        <ActionForm
                          action={removeManagedCourierAssociationAction}
                          submitLabel={t("delivery.seller.removeAssociation")}
                          pendingLabel={t("delivery.common.saving")}
                          variant="ghost"
                          className="mt-2"
                        >
                          <input type="hidden" name="courierId" value={courier.id} />
                          <Field
                            label={t("delivery.seller.removeReasonLabel")}
                            htmlFor={`remove-reason-${courier.id}`}
                          >
                            <Input
                              id={`remove-reason-${courier.id}`}
                              name="reason"
                              required
                              minLength={3}
                              maxLength={500}
                            />
                          </Field>
                        </ActionForm>
                      </div>
                    </>
                  ) : (
                    <p className="mt-3 border-t border-border pt-3 text-[0.6875rem] leading-5 text-muted-foreground">
                      {t("delivery.seller.detachedNote")}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-2">
        <section className="overflow-hidden rounded-xl border border-border bg-surface">
          <div className="flex items-center gap-2 border-b border-border px-4 py-3.5">
            <MapPin className="size-4 text-muted-foreground" aria-hidden="true" />
            <h2 className="text-[0.8125rem] font-semibold">{t("delivery.seller.coverageTitle")}</h2>
          </div>
          <div className="px-4 py-4">
            <p className="text-xs leading-5 text-muted-foreground">
              {t("delivery.seller.coverageIntro")}
            </p>
            {coverage.length === 0 ? (
              <p className="mt-3 text-xs text-muted-foreground">
                {t("delivery.seller.coverageEmpty")}
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-border">
                {coverage.map((area) => (
                  <li
                    key={`${area.region}-${area.district}`}
                    className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"
                  >
                    <span className="font-medium">
                      {area.region}
                      {area.district ? `, ${area.district}` : ""}
                    </span>
                    <span className="text-muted-foreground">
                      {t("delivery.seller.coverageSummary", {
                        approved: area.approved,
                        total: area.total,
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-[0.6875rem] leading-5 text-muted-foreground">
              {t("delivery.seller.coverageNote")}
            </p>
          </div>
        </section>

        <section className="overflow-hidden rounded-xl border border-border bg-surface">
          <div className="flex items-center gap-2 border-b border-border px-4 py-3.5">
            <Truck className="size-4 text-muted-foreground" aria-hidden="true" />
            <h2 className="text-[0.8125rem] font-semibold">
              {t("delivery.seller.teamAssignmentsTitle")}
            </h2>
          </div>
          {assignments.length === 0 ? (
            <p className="px-4 py-6 text-xs text-muted-foreground">
              {t("delivery.seller.teamAssignmentsEmpty")}
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {assignments.map((assignment) => (
                <li
                  key={assignment.id}
                  className="flex flex-wrap items-start justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0">
                    <Link
                      href={`/vendor/deliveries/${assignment.shipment.id}`}
                      className="font-mono text-xs font-medium tabular-nums underline-offset-4 hover:underline"
                    >
                      {assignment.shipment.shipmentNumber}
                    </Link>
                    <p className="mt-0.5 truncate text-[0.6875rem] text-muted-foreground">
                      {assignment.courier?.legalName ?? t("delivery.seller.unassigned")}
                    </p>
                    <p className="mt-0.5 text-[0.6875rem] text-muted-foreground">
                      {t("delivery.seller.assignmentOfferedAt", {
                        date: formatDate(assignment.createdAt),
                      })}
                    </p>
                    {assignment.declineReason ? (
                      <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">
                        {t("delivery.seller.assignmentDeclinedReason", {
                          reason: assignment.declineReason,
                        })}
                      </p>
                    ) : null}
                  </div>
                  <Badge tone={assignmentStatusTone(assignment.status)}>
                    {t(ASSIGNMENT_STATUS_LABEL_KEYS[assignment.status])}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}

function Kpi({ label, value }: { label: string; value: number | string }) {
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

async function CouriersSkeleton() {
  const { t } = await getServerI18n();
  return (
    <div role="status" aria-label={t("common.loading")}>
      <Skeleton className="h-7 w-44" />
      <Skeleton className="mt-2 h-3.5 w-72 max-w-full" />
      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-80 w-full rounded-xl" />
        <Skeleton className="h-80 w-full rounded-xl" />
      </div>
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
