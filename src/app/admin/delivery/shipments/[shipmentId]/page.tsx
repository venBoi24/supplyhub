import type { Metadata } from "next";
import { Banknote, ClipboardCheck, Clock3, Flag, Handshake, MapPin, Truck } from "lucide-react";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { ShipmentStatusBadge } from "@/components/delivery/shipment-status-badge";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { decimalToCents, formatMoney } from "@/features/catalog/money";
import { ASSIGNMENT_STATUS_LABEL_KEYS, assignmentStatusTone } from "@/features/delivery/status";
import { loadAdminShipment } from "@/server/delivery/queries";
import { requireAdmin } from "@/server/auth/guards";
import { getServerI18n } from "@/i18n/server";
import type { DeliveryDisputeStatus, UserRole } from "@/generated/prisma/enums";

import { BackLink, DeliveryNav, DetailLine, Section } from "../../_ui/panels";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.admin.shipmentsTitle"),
    description: t("delivery.admin.shipmentsIntro"),
    robots: { index: false, follow: false },
  };
}

const ACTOR_KEYS: Record<UserRole, string> = {
  VENDOR: "delivery.admin.actorSeller",
  COURIER: "delivery.admin.actorCourier",
  ADMIN: "delivery.admin.actorAdmin",
  DELIVERY_COMPANY: "delivery.statuses.disputeParty.DELIVERY_COMPANY",
  CUSTOMER: "delivery.statuses.disputeParty.BUYER",
};

function disputeTone(status: DeliveryDisputeStatus) {
  if (status === "RESOLVED" || status === "CLOSED") return "success" as const;
  if (status === "REJECTED") return "danger" as const;
  if (status === "AWAITING_EVIDENCE") return "clay" as const;
  return "accent" as const;
}

function coordinates(latitude: unknown, longitude: unknown): string | null {
  if (
    latitude === null ||
    latitude === undefined ||
    longitude === null ||
    longitude === undefined
  ) {
    return null;
  }
  return `${Number(latitude).toFixed(5)}, ${Number(longitude).toFixed(5)}`;
}

export default function AdminShipmentDetailPage(
  props: PageProps<"/admin/delivery/shipments/[shipmentId]">,
) {
  return (
    <Suspense fallback={<DetailSkeleton />}>
      <DetailContent params={props.params} />
    </Suspense>
  );
}

async function DetailContent({
  params,
}: {
  params: PageProps<"/admin/delivery/shipments/[shipmentId]">["params"];
}) {
  const { t, formatDate } = await getServerI18n();
  await requireAdmin();
  const { shipmentId } = await params;
  const shipment = await loadAdminShipment(shipmentId);
  if (!shipment) notFound();

  const activeAssignment = shipment.assignments.find((assignment) => assignment.isActive) ?? null;
  const fee = shipment.deliveryFeeRecord;
  const feeCurrency = fee?.currency ?? shipment.currency;

  return (
    <div className="px-4 py-6 sm:px-6 lg:px-8">
      <BackLink href="/admin/delivery/shipments" label={t("delivery.admin.detailBack")} />

      <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-mono text-xl font-semibold tracking-[-0.01em] break-all tabular-nums sm:text-2xl">
            {shipment.shipmentNumber}
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            {shipment.vendor.name} → {shipment.dropoffCity}
            {shipment.dropoffRegion ? `, ${shipment.dropoffRegion}` : ""} ·{" "}
            {t("delivery.admin.createdOn", { date: formatDate(shipment.createdAt) })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ShipmentStatusBadge status={shipment.status} t={t} />
          <Badge tone="neutral">{t(`delivery.statuses.provider.${shipment.providerType}`)}</Badge>
          <Badge tone="neutral">{t(`delivery.statuses.method.${shipment.deliveryMethod}`)}</Badge>
        </div>
      </div>

      <div className="mt-4">
        <DeliveryNav active="/admin/delivery/shipments" t={t} />
      </div>

      <div className="mt-3 grid items-start gap-3 lg:grid-cols-2">
        <Section icon={MapPin} title={t("delivery.admin.detailRouteTitle")}>
          <div className="space-y-3 px-4 py-4 text-xs leading-5">
            <div>
              <p className="text-[0.6875rem] font-medium tracking-wide text-muted-foreground uppercase">
                {t("delivery.admin.detailPickupLabel")}
              </p>
              <address className="mt-1 space-y-0.5 not-italic">
                <p className="font-medium">{shipment.pickupName}</p>
                <p>{shipment.pickupAddressLine1}</p>
                {shipment.pickupAddressLine2 ? <p>{shipment.pickupAddressLine2}</p> : null}
                <p>
                  {[shipment.pickupCity, shipment.pickupRegion].filter(Boolean).join(", ") ||
                    shipment.pickupCountryCode}
                </p>
                {coordinates(shipment.pickupLatitude, shipment.pickupLongitude) ? (
                  <p className="font-mono text-[0.6875rem] text-muted-foreground">
                    {coordinates(shipment.pickupLatitude, shipment.pickupLongitude)}
                  </p>
                ) : null}
              </address>
            </div>
            <div className="border-t border-border pt-3">
              <p className="text-[0.6875rem] font-medium tracking-wide text-muted-foreground uppercase">
                {t("delivery.admin.detailDropoffLabel")}
              </p>
              <address className="mt-1 space-y-0.5 not-italic">
                <p className="font-medium">{shipment.recipientName}</p>
                <p>{shipment.dropoffAddressLine1}</p>
                {shipment.dropoffAddressLine2 ? <p>{shipment.dropoffAddressLine2}</p> : null}
                <p>
                  {shipment.dropoffCity}
                  {shipment.dropoffRegion ? `, ${shipment.dropoffRegion}` : ""}
                </p>
                {shipment.recipientPhone ? <p>{shipment.recipientPhone}</p> : null}
                {shipment.deliveryInstructions ? (
                  <p className="text-muted-foreground">{shipment.deliveryInstructions}</p>
                ) : null}
                {coordinates(shipment.dropoffLatitude, shipment.dropoffLongitude) ? (
                  <p className="font-mono text-[0.6875rem] text-muted-foreground">
                    {coordinates(shipment.dropoffLatitude, shipment.dropoffLongitude)}
                  </p>
                ) : null}
              </address>
            </div>
          </div>
        </Section>

        <Section icon={Truck} title={t("delivery.admin.detailAssignmentTitle")}>
          {shipment.assignments.length === 0 ? (
            <p className="px-4 py-4 text-xs text-muted-foreground">
              {t("delivery.admin.detailNoAssignment")}
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {shipment.assignments.map((assignment) => (
                <li key={assignment.id} className="px-4 py-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="font-medium">
                      {assignment.courier?.legalName ??
                        assignment.company?.name ??
                        t("delivery.admin.notAssigned")}
                    </span>
                    <span className="flex flex-wrap items-center gap-1.5">
                      {assignment.isActive ? (
                        <Badge tone="accent">{t("delivery.seller.assignmentActive")}</Badge>
                      ) : null}
                      <Badge tone={assignmentStatusTone(assignment.status)}>
                        {t(ASSIGNMENT_STATUS_LABEL_KEYS[assignment.status])}
                      </Badge>
                    </span>
                  </div>
                  <p className="mt-1 text-[0.6875rem] text-muted-foreground">
                    {assignment.assignedById === null
                      ? t("delivery.admin.detailAssignedByMatching")
                      : null}
                    {assignment.courier?.user.email
                      ? `${assignment.assignedById === null ? " · " : ""}${assignment.courier.user.email}`
                      : ""}
                    {assignment.courier?.phone ? ` · ${assignment.courier.phone}` : ""}
                    {assignment.company?.phone ? ` · ${assignment.company.phone}` : ""}
                  </p>
                  <p className="text-[0.6875rem] text-muted-foreground">
                    {t("delivery.admin.createdOn", { date: formatDate(assignment.createdAt) })}
                    {assignment.expiresAt
                      ? ` · ${t("delivery.admin.detailExpiresAt", { date: formatDate(assignment.expiresAt) })}`
                      : ""}
                  </p>
                  {assignment.declineReason ? (
                    <p className="mt-1 text-[0.6875rem] text-muted-foreground">
                      {t("delivery.admin.detailDeclineReason")}: {assignment.declineReason}
                    </p>
                  ) : null}
                  {assignment.note ? (
                    <p className="mt-1 text-[0.6875rem] text-muted-foreground">{assignment.note}</p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section icon={Handshake} title={t("delivery.admin.detailHandoverTitle")}>
          {shipment.pickupConfirmations.length === 0 ? (
            <p className="px-4 py-4 text-xs text-muted-foreground">
              {t("delivery.admin.detailHandoverEmpty")}
            </p>
          ) : (
            <dl className="px-4 py-2">
              {shipment.pickupConfirmations.map((confirmation) => (
                <DetailLine
                  key={`${confirmation.party}-${confirmation.createdAt.toISOString()}`}
                  label={`${t(`delivery.statuses.disputeParty.${confirmation.party}`)} · ${t(
                    "delivery.admin.detailHandoverAt",
                  )} ${formatDate(confirmation.createdAt)}`}
                  value={
                    <span className="space-x-2">
                      <span>{confirmation.actor?.name ?? confirmation.actor?.email ?? "—"}</span>
                      {coordinates(confirmation.latitude, confirmation.longitude) ? (
                        <span className="font-mono text-[0.6875rem] text-muted-foreground">
                          {coordinates(confirmation.latitude, confirmation.longitude)}
                        </span>
                      ) : null}
                    </span>
                  }
                />
              ))}
            </dl>
          )}
        </Section>

        <Section icon={Banknote} title={t("delivery.admin.detailFeeTitle")}>
          {!fee ? (
            <p className="px-4 py-4 text-xs text-muted-foreground">
              {t("delivery.admin.detailFeeEmpty")}
            </p>
          ) : (
            <dl className="px-4 py-2">
              <DetailLine
                label={t("delivery.admin.detailFeeExpected")}
                value={formatMoney(decimalToCents(fee.expectedFee), feeCurrency)}
              />
              <DetailLine
                label={t("delivery.admin.detailFeeActual")}
                value={
                  fee.actualFee != null
                    ? formatMoney(decimalToCents(fee.actualFee), feeCurrency)
                    : "—"
                }
              />
              <DetailLine
                label={t("delivery.admin.detailFeeMethod")}
                value={
                  fee.collectionMethod ? t(`delivery.fee.methods.${fee.collectionMethod}`) : "—"
                }
              />
              <DetailLine
                label={t("delivery.admin.detailFeeStatus")}
                value={
                  fee.confirmationStatus === "CONFIRMED"
                    ? t("delivery.fee.statusConfirmed")
                    : t("delivery.fee.statusPending")
                }
              />
              <DetailLine
                label={t("delivery.admin.detailFeeReference")}
                value={fee.transactionReference ?? "—"}
              />
              <DetailLine
                label={t("delivery.admin.detailFeeCourier")}
                value={fee.courier?.legalName ?? "—"}
              />
              <DetailLine
                label={t("delivery.admin.detailFeeRecordedBy")}
                value={fee.recordedBy?.name ?? fee.recordedBy?.email ?? "—"}
              />
            </dl>
          )}
        </Section>

        <Section icon={Flag} title={t("delivery.admin.detailDisputesTitle")}>
          {shipment.disputes.length === 0 ? (
            <p className="px-4 py-4 text-xs text-muted-foreground">
              {t("delivery.admin.detailNoDisputes")}
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {shipment.disputes.map((dispute) => (
                <li key={dispute.id} className="space-y-1 px-4 py-3 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={disputeTone(dispute.status)}>
                      {t(`delivery.statuses.dispute.${dispute.status}`)}
                    </Badge>
                    <Badge tone="neutral">
                      {t(`delivery.statuses.disputeParty.${dispute.party}`)}
                    </Badge>
                    <span className="text-[0.6875rem] text-muted-foreground">
                      {formatDate(dispute.createdAt)}
                    </span>
                  </div>
                  <p className="font-medium">{dispute.reason}</p>
                  {dispute.detail ? (
                    <p className="text-muted-foreground">{dispute.detail}</p>
                  ) : null}
                  {dispute.resolution ? (
                    <p className="text-muted-foreground">
                      {t("delivery.admin.disputeResolutionLabel")}: {dispute.resolution}
                    </p>
                  ) : null}
                  <p className="text-[0.6875rem] text-muted-foreground">
                    {t("delivery.admin.disputePartyLabel")} ·{" "}
                    {dispute.openedBy?.name ?? dispute.openedBy?.email ?? "—"}
                    {dispute.resolvedBy
                      ? ` · ${dispute.resolvedBy.name ?? dispute.resolvedBy.email}`
                      : ""}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section icon={ClipboardCheck} title={t("delivery.admin.detailProofsTitle")}>
          {shipment.proofs.length === 0 ? (
            <p className="px-4 py-4 text-xs text-muted-foreground">
              {t("delivery.admin.detailNoProofs")}
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {shipment.proofs.map((proof) => (
                <li key={proof.id} className="px-4 py-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="font-medium">{t(`delivery.proofTypes.${proof.type}`)}</span>
                    <Badge tone={proof.otpVerifiedAt ? "success" : "accent"}>
                      {proof.otpVerifiedAt
                        ? t("delivery.admin.detailProofVerified")
                        : t("delivery.admin.detailProofPending")}
                    </Badge>
                  </div>
                  <p className="mt-1 text-[0.6875rem] text-muted-foreground">
                    {t("delivery.admin.detailProofCreated")}: {formatDate(proof.capturedAt)}
                    {proof.otpExpiresAt
                      ? ` · ${t("delivery.admin.detailProofExpires")}: ${formatDate(proof.otpExpiresAt)}`
                      : ""}
                    {` · ${t("delivery.admin.detailProofAttempts")}: ${proof.otpAttempts}`}
                  </p>
                  {proof.recipientUserId ? (
                    <p className="text-[0.6875rem] text-muted-foreground">
                      {t("delivery.admin.detailProofRecipientBound")}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </Section>

        <div className="lg:col-span-2">
          <Section icon={Clock3} title={t("delivery.admin.detailHistoryTitle")}>
            {shipment.statusHistory.length === 0 ? (
              <p className="px-4 py-4 text-xs text-muted-foreground">
                {t("delivery.admin.detailNoHistory")}
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {shipment.statusHistory.map((event) => (
                  <li key={event.id} className="px-4 py-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="font-medium">
                        {event.fromStatus ? (
                          <>{t(`delivery.statuses.shipment.${event.fromStatus}`)} → </>
                        ) : null}
                        {t(`delivery.statuses.shipment.${event.toStatus}`)}
                      </span>
                      <span className="text-[0.6875rem] text-muted-foreground">
                        {formatDate(event.createdAt)}
                      </span>
                    </div>
                    <p className="mt-1 text-[0.6875rem] text-muted-foreground">
                      {t("delivery.admin.detailActor")} ·{" "}
                      {event.actorRole
                        ? t(ACTOR_KEYS[event.actorRole])
                        : t("delivery.admin.actorSystem")}
                      {event.actor ? ` · ${event.actor.name ?? event.actor.email}` : ""}
                      {coordinates(event.latitude, event.longitude)
                        ? ` · ${t("delivery.admin.detailPositionLabel")}: ${coordinates(
                            event.latitude,
                            event.longitude,
                          )}`
                        : ""}
                    </p>
                    {event.failureReason ? (
                      <p className="mt-1 text-[0.6875rem] text-muted-foreground">
                        {t(`delivery.reasons.${event.failureReason}`)}
                      </p>
                    ) : null}
                    {event.note ? (
                      <p className="mt-1 text-[0.6875rem] text-muted-foreground">{event.note}</p>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
      </div>
    </div>
  );
}

async function DetailSkeleton() {
  const { t } = await getServerI18n();
  return (
    <div role="status" aria-label={t("common.loading")} className="px-4 py-6 sm:px-6 lg:px-8">
      <Skeleton className="h-4 w-28" />
      <Skeleton className="mt-3 h-7 w-64 max-w-full" />
      <Skeleton className="mt-2 h-3.5 w-80 max-w-full" />
      <Skeleton className="mt-4 h-9 w-full max-w-3xl" />
      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <Skeleton className="h-64 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
