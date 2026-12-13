import type { Metadata } from "next";
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  ClipboardList,
  FileWarning,
  FlaskConical,
  History,
  IdCard,
  ShieldCheck,
  Truck,
} from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { ActionForm } from "@/components/delivery/action-form";
import { MatchingHeartbeat } from "@/components/delivery/matching-heartbeat";
import { OfferCountdown } from "@/components/delivery/offer-countdown";
import { ShipmentStatusBadge } from "@/components/delivery/shipment-status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  acceptAssignmentAction,
  declineAssignmentAction,
  resubmitCourierApplicationAction,
  setAvailabilityAction,
  setFeeCollectionMethodsAction,
} from "@/features/delivery/actions";
import {
  COURIER_COMPLETION_FIELD_LABEL_KEYS,
  COURIER_VERIFICATION_LABEL_KEYS,
  canCourierAcceptOffers,
  computeCourierProfileCompletion,
  courierApplicationStage,
  courierCanResubmit,
  getCourierDocumentIssues,
  getCourierVerificationState,
} from "@/features/delivery/courier-status";
import {
  ACCOUNT_STATUS_LABEL_KEYS,
  APPLICATION_STATUS_LABEL_KEYS,
  AVAILABILITY_LABEL_KEYS,
  DOCUMENT_STATUS_LABEL_KEYS,
  accountStatusTone,
  documentStatusTone,
} from "@/features/delivery/status";
import { decimalToCents, formatMoney } from "@/features/catalog/money";
import {
  countUnreadAccountNotifications,
  listAccountNotifications,
} from "@/features/account/notifications";
import {
  getCourierDeliveryStats,
  getCourierProfileByUser,
  listCourierOffers,
  listCourierShipments,
} from "@/server/delivery/queries";
import { requireCourier } from "@/server/auth/guards";
import { getServerI18n } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.courier.title"),
    description: t("delivery.courier.intro"),
    robots: { index: false, follow: false },
  };
}

export default function CourierDashboardPage() {
  return (
    <Suspense fallback={<CourierSkeleton />}>
      <CourierContent />
    </Suspense>
  );
}

async function CourierContent() {
  const [{ t, formatDate }, { actor }] = await Promise.all([
    getServerI18n(),
    requireCourier("/courier"),
  ]);
  const profile = await getCourierProfileByUser(actor.id);

  if (!profile) {
    return (
      <Notice tone="warning">
        {t("delivery.courier.missingProfileBody")}{" "}
        <Link href="/courier/register" className="font-semibold underline">
          {t("delivery.courier.goToRegistration")}
        </Link>
      </Notice>
    );
  }

  const application = profile.applications[0] ?? null;
  const documents = application?.documents ?? [];
  const stage = courierApplicationStage(profile.status, application?.status);
  const canAcceptOffers = canCourierAcceptOffers(profile.status) && stage === "approved";
  const canResubmit = courierCanResubmit(stage);
  const verification = getCourierVerificationState(documents);
  const issues = getCourierDocumentIssues(documents);
  const completion = computeCourierProfileCompletion({
    legalName: profile.legalName,
    phone: profile.phone,
    residentialAddress: profile.residentialAddress,
    region: profile.region,
    district: profile.district,
    vehicle: profile.vehicles[0] ?? null,
    documents,
  });
  const reviewNote = application?.rejectionReason ?? application?.reviewNote ?? null;
  const sellerManaged = profile.registrationSource === "SELLER_MANAGED";
  const sellerName = profile.vendor?.companyName || profile.vendor?.name || null;
  const submitted = Boolean(application?.submittedAt);
  const inReview = stage !== "rejected" && stage !== "resubmission";
  // A DRAFT is not "pending": nobody is reviewing it yet, and the applicant still owns the next
  // move. Naming that clearly — and linking straight to the page that finishes it — is what keeps
  // a half-finished registration from sitting silently.
  const unfinished = stage === "draft" && !submitted;
  const lockedTitle = !inReview
    ? t("delivery.courier.rejectedTitle")
    : unfinished
      ? t("delivery.courier.finishApplicationTitle")
      : sellerManaged
        ? t("delivery.courier.managedReviewTitle")
        : t("delivery.courier.offersLockedTitle");
  const lockedBody = !inReview
    ? (reviewNote ?? t("delivery.courier.offersLockedBody"))
    : unfinished
      ? sellerManaged
        ? t("delivery.courier.finishApplicationBody")
        : t("delivery.courier.finishIndependentBody")
      : sellerManaged
        ? t("delivery.courier.managedReviewBody", { seller: sellerName ?? "" })
        : t("delivery.courier.offersLockedBody");

  const [offers, shipments, stats, notifications, unreadCount] = await Promise.all([
    canAcceptOffers ? listCourierOffers(profile.id) : Promise.resolve([]),
    canAcceptOffers ? listCourierShipments(profile.id) : Promise.resolve([]),
    canAcceptOffers ? getCourierDeliveryStats(profile.id) : Promise.resolve(null),
    listAccountNotifications(actor.id, 5),
    countUnreadAccountNotifications(actor.id),
  ]);

  const activeShipments = shipments.filter(
    (shipment) => !["DELIVERED", "RETURNED", "CANCELLED"].includes(shipment.status),
  );
  const history = shipments.filter((shipment) =>
    ["DELIVERED", "RETURNED", "CANCELLED"].includes(shipment.status),
  );

  return (
    <>
      <MatchingHeartbeat />
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] text-balance sm:text-[1.75rem]">
            {t("delivery.courier.title")}
          </h1>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground sm:text-[0.8125rem]">
            {t("delivery.courier.intro")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {process.env.NODE_ENV !== "production" ? (
            <Button asChild variant="secondary" size="sm">
              <Link href="/courier/preview">
                <FlaskConical className="size-4" aria-hidden="true" />
                {t("delivery.preview.courier.pageTitle")}
              </Link>
            </Button>
          ) : null}
          <Button asChild variant="secondary" size="sm">
            <Link href="/courier/details">
              <IdCard className="size-4" aria-hidden="true" />
              {t("delivery.details.reviewCta")}
            </Link>
          </Button>
          <Badge tone={accountStatusTone(profile.status)}>
            {t(ACCOUNT_STATUS_LABEL_KEYS[profile.status])}
          </Badge>
          {application ? (
            <Badge tone="neutral">{t(APPLICATION_STATUS_LABEL_KEYS[application.status])}</Badge>
          ) : null}
          {sellerManaged ? (
            <Badge tone="accent">
              {sellerName
                ? t("delivery.details.sellerFor", { seller: sellerName })
                : t("delivery.courier.managed")}
            </Badge>
          ) : null}
        </div>
      </div>

      {sellerManaged && !profile.identityConfirmedAt ? (
        <Notice tone="warning" className="mb-4">
          {t("delivery.details.confirmPrompt")}{" "}
          <Link href="/courier/details" className="font-semibold underline">
            {t("delivery.details.reviewCta")}
          </Link>
        </Notice>
      ) : null}

      {stats ? (
        <dl className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatTile label={t("delivery.courier.statsAvailable")} value={stats.available} />
          <StatTile label={t("delivery.courier.statsAssigned")} value={stats.assigned} />
          <StatTile label={t("delivery.courier.statsInProgress")} value={stats.inProgress} />
          <StatTile label={t("delivery.courier.statsCompleted")} value={stats.completed} />
        </dl>
      ) : null}

      <div className="grid items-start gap-3 lg:grid-cols-[1fr_1.2fr]">
        <section className="overflow-hidden rounded-xl border border-border bg-surface">
          <div className="border-b border-border px-4 py-3.5">
            <h2 className="text-[0.8125rem] font-semibold">
              {t("delivery.courier.profileHeading")}
            </h2>
          </div>

          <div className="border-b border-border px-4 py-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
              <span className="font-medium">{t("delivery.courier.profileCompletion")}</span>
              <span className="text-muted-foreground tabular-nums">
                {t("delivery.courier.profileCompletionValue", {
                  completed: completion.completed,
                  total: completion.total,
                  percent: completion.percent,
                })}
              </span>
            </div>
            <div
              className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-muted"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={completion.percent}
              aria-label={t("delivery.courier.profileCompletion")}
            >
              <div
                className="h-full rounded-full bg-accent transition-[width]"
                style={{ width: `${completion.percent}%` }}
              />
            </div>
            {completion.missing.length > 0 ? (
              <p className="mt-2 text-xs leading-5 text-muted-foreground">
                {t("delivery.courier.profileCompletionMissing")}:{" "}
                {completion.missing
                  .map((field) => t(COURIER_COMPLETION_FIELD_LABEL_KEYS[field]))
                  .join(", ")}
              </p>
            ) : null}
          </div>

          <dl className="divide-y divide-border px-4 text-sm">
            <Row label={t("delivery.common.name")} value={profile.legalName} />
            <Row label={t("delivery.common.phone")} value={profile.phone} />
            <Row
              label={t("delivery.common.area")}
              value={`${profile.region}${profile.district ? `, ${profile.district}` : ""}`}
            />
            <Row
              label={t("delivery.courier.applicationStatusLabel")}
              value={
                application
                  ? t(APPLICATION_STATUS_LABEL_KEYS[application.status])
                  : t("common.empty")
              }
            />
            <Row
              label={t("delivery.courier.verificationLabel")}
              value={t(COURIER_VERIFICATION_LABEL_KEYS[verification])}
            />
            {canAcceptOffers ? (
              <Row
                label={t("delivery.common.availability")}
                value={t(AVAILABILITY_LABEL_KEYS[profile.availability])}
              />
            ) : null}
            <Row
              label={t("delivery.common.managedBy")}
              value={
                sellerManaged
                  ? (sellerName ?? t("delivery.courier.managed"))
                  : t("delivery.courier.independent")
              }
            />
            {application?.submittedAt ? (
              <Row
                label={t("delivery.courier.submittedOn")}
                value={formatDate(application.submittedAt)}
              />
            ) : null}
            {profile.approvedAt ? (
              <Row label={t("delivery.common.approvedOn")} value={formatDate(profile.approvedAt)} />
            ) : null}
            {profile.suspensionReason ? (
              <Row
                label={t("delivery.courier.suspensionReasonLabel")}
                value={profile.suspensionReason}
              />
            ) : null}
          </dl>

          {reviewNote ? (
            <div className="border-t border-border px-4 py-3">
              <p className="text-xs font-medium">{t("delivery.courier.reviewerNote")}</p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">{reviewNote}</p>
            </div>
          ) : null}

          {canResubmit ? (
            <div className="border-t border-border px-4 py-4">
              <ActionForm
                action={resubmitCourierApplicationAction}
                submitLabel={t("delivery.courier.resubmit")}
                pendingLabel={t("delivery.common.saving")}
                variant="secondary"
              >
                <p className="text-xs leading-5 text-muted-foreground">
                  {t("delivery.courier.resubmitHint")}
                </p>
              </ActionForm>
            </div>
          ) : null}

          {canAcceptOffers ? (
            <div className="border-t border-border px-4 py-4">
              <ActionForm
                action={setAvailabilityAction}
                submitLabel={t("delivery.common.update")}
                pendingLabel={t("delivery.common.saving")}
                variant="secondary"
              >
                <Field label={t("delivery.common.availability")} htmlFor="courier-availability">
                  <Select
                    id="courier-availability"
                    name="availability"
                    defaultValue={profile.availability}
                  >
                    <option value="OFFLINE">{t("delivery.statuses.availability.OFFLINE")}</option>
                    <option value="ONLINE">{t("delivery.statuses.availability.ONLINE")}</option>
                    <option value="ON_DELIVERY">
                      {t("delivery.statuses.availability.ON_DELIVERY")}
                    </option>
                  </Select>
                </Field>
              </ActionForm>
            </div>
          ) : (
            <p className="border-t border-border px-4 py-4 text-xs leading-5 text-muted-foreground">
              {unfinished ? t("delivery.courier.draftHint") : t("delivery.courier.pendingHint")}{" "}
              {t("delivery.courier.availabilityLocked")}
            </p>
          )}

          {canAcceptOffers ? (
            <div className="border-t border-border px-4 py-4">
              <p className="text-xs font-semibold">{t("delivery.courier.feeMethodsTitle")}</p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                {t("delivery.courier.feeMethodsIntro")}
              </p>
              <ActionForm
                action={setFeeCollectionMethodsAction}
                submitLabel={t("delivery.courier.feeMethodsSubmit")}
                pendingLabel={t("delivery.common.saving")}
                variant="secondary"
                className="mt-3"
              >
                <fieldset className="flex flex-wrap gap-x-4 gap-y-2">
                  <legend className="sr-only">{t("delivery.courier.feeMethodsTitle")}</legend>
                  {(["CASH", "MOBILE_MONEY", "OTHER"] as const).map((method) => (
                    <label key={method} className="flex items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        name="methods"
                        value={method}
                        defaultChecked={profile.feeCollectionMethods.includes(method)}
                        className="size-4"
                      />
                      {t(`delivery.fee.methods.${method}`)}
                    </label>
                  ))}
                </fieldset>
              </ActionForm>
            </div>
          ) : null}

          <div className="flex flex-wrap gap-2 border-t border-border px-4 py-3">
            <Button asChild variant="ghost" size="sm">
              <Link href="/courier/documents">{t("delivery.nav.documents")}</Link>
            </Button>
            <Button asChild variant="ghost" size="sm">
              <Link href="/courier/profile">{t("delivery.nav.profile")}</Link>
            </Button>
          </div>
        </section>

        <div className="space-y-3">
          <section className="overflow-hidden rounded-xl border border-border bg-surface">
            <div className="flex items-center gap-2 border-b border-border px-4 py-3.5">
              <ShieldCheck className="size-4 text-muted-foreground" aria-hidden="true" />
              <h2 className="text-[0.8125rem] font-semibold">
                {t("delivery.courier.applicationHeading")}
              </h2>
            </div>
            <div className="space-y-3 px-4 py-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-medium">{t("delivery.courier.verificationLabel")}</p>
                <span className="text-xs text-muted-foreground">
                  {t(COURIER_VERIFICATION_LABEL_KEYS[verification])}
                </span>
              </div>

              {issues.missing.length > 0 ? (
                <Notice tone="warning">
                  <span className="font-medium">{t("delivery.courier.missingDocuments")}</span>
                  <span className="mt-1 block">
                    {issues.missing.map((type) => t(`delivery.documentTypes.${type}`)).join(", ")}
                  </span>
                </Notice>
              ) : null}

              {issues.needsAttention.length > 0 ? (
                <Notice tone="danger">
                  <span className="font-medium">
                    {t("delivery.courier.documentsNeedAttention")}
                  </span>
                  <span className="mt-1 block">
                    {issues.needsAttention
                      .map((document) => {
                        const note = document.reviewNote ? ` — ${document.reviewNote}` : "";
                        return `${t(`delivery.documentTypes.${document.type}`)} (${t(
                          DOCUMENT_STATUS_LABEL_KEYS[document.status],
                        )})${note}`;
                      })
                      .join("; ")}
                  </span>
                </Notice>
              ) : null}

              {issues.missing.length === 0 && issues.needsAttention.length === 0 ? (
                <p className="flex items-start gap-2 text-xs leading-5 text-muted-foreground">
                  <CheckCircle2
                    className="mt-0.5 size-4 shrink-0 text-success"
                    aria-hidden="true"
                  />
                  {t("delivery.courier.noDocumentIssues")}
                </p>
              ) : null}

              {documents.length > 0 ? (
                <ul className="divide-y divide-border rounded-lg border border-border">
                  {documents.map((document) => (
                    <li
                      key={document.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
                    >
                      <span className="text-xs">
                        {t(`delivery.documentTypes.${document.type}`)}
                      </span>
                      <Badge tone={documentStatusTone(document.status)}>
                        {t(DOCUMENT_STATUS_LABEL_KEYS[document.status])}
                      </Badge>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs leading-5 text-muted-foreground">
                  {t("delivery.courier.noDocuments")}
                </p>
              )}

              <Button asChild variant="secondary" size="sm">
                <Link href="/courier/documents">{t("delivery.nav.documents")}</Link>
              </Button>
            </div>
          </section>

          <section className="overflow-hidden rounded-xl border border-border bg-surface">
            <div className="flex items-center gap-2 border-b border-border px-4 py-3.5">
              <ClipboardList className="size-4 text-muted-foreground" aria-hidden="true" />
              <h2 className="text-[0.8125rem] font-semibold">
                {canAcceptOffers
                  ? t("delivery.courier.offersHeading", { count: offers.length })
                  : t("delivery.courier.offersHeading", { count: 0 })}
              </h2>
            </div>
            {!canAcceptOffers ? (
              <div className="px-4 py-4">
                <Notice tone="warning">
                  <span className="font-medium">{t("delivery.courier.offersLockedTitle")}</span>
                  <span className="mt-1 block">{t("delivery.courier.offersLockedBody")}</span>
                </Notice>
              </div>
            ) : offers.length === 0 ? (
              <p className="px-4 py-8 text-center text-xs text-muted-foreground">
                {t("delivery.courier.noOffers")}
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {offers.map((offer) => (
                  <li key={offer.id} className="px-4 py-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-medium tabular-nums">
                          {offer.shipment.shipmentNumber}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {offer.shipment.vendor.name} · {offer.shipment.order.orderNumber}
                        </p>
                        <p className="mt-1 text-xs">
                          {offer.shipment.pickupCity ?? "—"} → {offer.shipment.dropoffCity}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                          {formatMoney(
                            decimalToCents(offer.shipment.deliveryFee),
                            offer.shipment.currency,
                          )}{" "}
                          · {t("delivery.common.packages", { count: offer.shipment.packageCount })}
                        </p>
                        {offer.expiresAt ? (
                          <div className="mt-1.5">
                            <OfferCountdown expiresAt={offer.expiresAt.toISOString()} />
                          </div>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <ActionForm
                          action={acceptAssignmentAction}
                          submitLabel={t("delivery.courier.accept")}
                          pendingLabel={t("delivery.common.saving")}
                          hideMessage
                        >
                          <input type="hidden" name="assignmentId" value={offer.id} />
                        </ActionForm>
                        <ActionForm
                          action={declineAssignmentAction}
                          submitLabel={t("delivery.courier.decline")}
                          pendingLabel={t("delivery.common.saving")}
                          variant="secondary"
                          hideMessage
                        >
                          <input type="hidden" name="assignmentId" value={offer.id} />
                        </ActionForm>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {canAcceptOffers ? (
            <section className="overflow-hidden rounded-xl border border-border bg-surface">
              <div className="flex items-center gap-2 border-b border-border px-4 py-3.5">
                <Truck className="size-4 text-muted-foreground" aria-hidden="true" />
                <h2 className="text-[0.8125rem] font-semibold">
                  {t("delivery.courier.activeHeading", { count: activeShipments.length })}
                </h2>
              </div>
              {activeShipments.length === 0 ? (
                <p className="px-4 py-8 text-center text-xs text-muted-foreground">
                  {t("delivery.courier.noActive")}
                </p>
              ) : (
                <ul className="divide-y divide-border">
                  {activeShipments.map((shipment) => (
                    <li key={shipment.id}>
                      <Link
                        href={`/courier/shipments/${shipment.id}`}
                        className="block px-4 py-4 transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="font-mono text-xs font-medium tabular-nums">
                            {shipment.shipmentNumber}
                          </p>
                          <ShipmentStatusBadge status={shipment.status} t={t} />
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {shipment.vendor.name} → {shipment.dropoffCity}
                        </p>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : (
            <section className="rounded-xl border border-border bg-surface px-4 py-4">
              <div className="flex items-start gap-2">
                {stage === "rejected" || stage === "resubmission" ? (
                  <FileWarning className="mt-0.5 size-4 shrink-0 text-clay" aria-hidden="true" />
                ) : (
                  <AlertCircle
                    className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                )}
                <div className="min-w-0">
                  <p className="text-xs font-medium">{lockedTitle}</p>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">{lockedBody}</p>
                  {unfinished ? (
                    <Button asChild variant="secondary" size="sm" className="mt-3">
                      <Link href="/courier/register/review">
                        {t("delivery.courier.submitApplication")}
                      </Link>
                    </Button>
                  ) : null}
                </div>
              </div>
            </section>
          )}

          {canAcceptOffers ? (
            <section className="overflow-hidden rounded-xl border border-border bg-surface">
              <div className="flex items-center gap-2 border-b border-border px-4 py-3.5">
                <History className="size-4 text-muted-foreground" aria-hidden="true" />
                <h2 className="text-[0.8125rem] font-semibold">
                  {t("delivery.courier.historyHeading", { count: history.length })}
                </h2>
              </div>
              {history.length === 0 ? (
                <p className="px-4 py-8 text-center text-xs text-muted-foreground">
                  {t("delivery.courier.noHistory")}
                </p>
              ) : (
                <ul className="divide-y divide-border">
                  {history.slice(0, 8).map((shipment) => (
                    <li key={shipment.id}>
                      <Link
                        href={`/courier/shipments/${shipment.id}`}
                        className="block px-4 py-4 transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="font-mono text-xs font-medium tabular-nums">
                            {shipment.shipmentNumber}
                          </p>
                          <ShipmentStatusBadge status={shipment.status} t={t} />
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {shipment.vendor.name} → {shipment.dropoffCity}
                        </p>
                        {shipment.deliveredAt ? (
                          <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                            {formatDate(shipment.deliveredAt)}
                          </p>
                        ) : null}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : null}

          <section className="overflow-hidden rounded-xl border border-border bg-surface">
            <div className="flex items-center gap-2 border-b border-border px-4 py-3.5">
              <Bell className="size-4 text-muted-foreground" aria-hidden="true" />
              <h2 className="text-[0.8125rem] font-semibold">
                {t("delivery.courier.notificationsHeading")}
              </h2>
              {unreadCount > 0 ? (
                <Badge tone="accent">
                  {t("delivery.courier.notificationsUnread", { count: unreadCount })}
                </Badge>
              ) : null}
            </div>
            {notifications.length === 0 ? (
              <p className="px-4 py-8 text-center text-xs text-muted-foreground">
                {t("delivery.courier.noNotifications")}
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {notifications.map((notification) => (
                  <li key={notification.id} className="px-4 py-3">
                    <p
                      className={
                        notification.readAt === null
                          ? "text-xs font-semibold"
                          : "text-xs font-medium"
                      }
                    >
                      {resolveMessage(
                        t,
                        notification.titleKey,
                        t("account.notifications.genericTitle"),
                      )}
                    </p>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">
                      {resolveMessage(
                        t,
                        notification.bodyKey,
                        t("account.notifications.genericBody"),
                      )}
                    </p>
                    <p className="mt-1 text-[0.6875rem] text-muted-foreground tabular-nums">
                      {formatDate(notification.createdAt)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-right text-xs font-medium">{value}</dd>
    </div>
  );
}

function StatTile({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border border-border bg-surface px-4 py-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 font-display text-2xl font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

/**
 * Notification titles and bodies are dictionary keys written by the workflow that created the
 * row. A key no locale defines would otherwise print itself, so the fallback keeps the panel
 * readable whatever the sender stored.
 */
function resolveMessage(t: (key: string) => string, key: string, fallback: string): string {
  const value = t(key);
  return value === key ? fallback : value;
}

async function CourierSkeleton() {
  const { t } = await getServerI18n();
  return (
    <div role="status" aria-label={t("common.loading")}>
      <Skeleton className="h-7 w-40" />
      <Skeleton className="mt-2 h-3.5 w-64 max-w-full" />
      <div className="mt-5 grid gap-3 lg:grid-cols-[1fr_1.2fr]">
        <Skeleton className="h-72 w-full rounded-xl" />
        <Skeleton className="h-72 w-full rounded-xl" />
      </div>
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
