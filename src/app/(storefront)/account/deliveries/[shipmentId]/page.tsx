import type { Metadata } from "next";
import { ArrowLeft, Banknote, Clock3, Flag, KeyRound, MapPin, Package } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { ActionForm } from "@/components/delivery/action-form";
import { BuyerCourierCard } from "@/components/delivery/buyer-courier-card";
import { RefreshTrackingButton } from "@/components/delivery/refresh-tracking-button";
import { ShipmentStatusBadge } from "@/components/delivery/shipment-status-badge";
import { ShipmentTimeline } from "@/components/delivery/shipment-timeline";
import { TrackingAutoRefresh } from "@/components/delivery/tracking-auto-refresh";
import { Badge } from "@/components/ui/badge";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import { cancelShipmentAction, openShipmentDisputeAction } from "@/features/delivery/actions";
import { decimalToCents, formatMoney } from "@/features/catalog/money";
import {
  buyerVehicle,
  courierLastKnownPosition,
  shipmentMapPoints,
} from "@/features/delivery/shipment-location";
import { PROVIDER_TYPE_LABEL_KEYS } from "@/features/delivery/status";
import { etaMinutes, haversineKm, isLocationFresh } from "@/features/delivery/matching-policy";
import { getBuyerShipment } from "@/server/delivery/queries";
import { getDeliveryFeeView } from "@/server/delivery/fees";
import { requireActor } from "@/server/auth/guards";
import { getServerI18n } from "@/i18n/server";
import type { DeliveryDisputeStatus, ShipmentStatus } from "@/generated/prisma/enums";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.buyer.detailTitle"),
    description: t("delivery.buyer.intro"),
    robots: { index: false, follow: false },
  };
}

const CANCELLABLE: readonly ShipmentStatus[] = [
  "PENDING",
  "READY_FOR_PICKUP",
  "ASSIGNED",
  "ACCEPTED",
  "ARRIVED_AT_PICKUP",
];

const IN_DELIVERY: readonly ShipmentStatus[] = [
  "PICKED_UP",
  "IN_TRANSIT",
  "OUT_FOR_DELIVERY",
  "ARRIVED_AT_DESTINATION",
];

const ACTIVE: readonly ShipmentStatus[] = [
  "PENDING",
  "READY_FOR_PICKUP",
  "ASSIGNED",
  "ACCEPTED",
  "ARRIVED_AT_PICKUP",
  ...IN_DELIVERY,
];

function disputeTone(status: DeliveryDisputeStatus) {
  if (status === "RESOLVED" || status === "CLOSED") return "success" as const;
  if (status === "REJECTED") return "danger" as const;
  if (status === "AWAITING_EVIDENCE") return "clay" as const;
  return "accent" as const;
}

export default function BuyerShipmentPage(props: PageProps<"/account/deliveries/[shipmentId]">) {
  return (
    <Suspense fallback={<ShipmentSkeleton />}>
      <ShipmentContent params={props.params} />
    </Suspense>
  );
}

async function ShipmentContent({
  params,
}: {
  params: PageProps<"/account/deliveries/[shipmentId]">["params"];
}) {
  const [{ t, formatDate, formatTime }, actor, { shipmentId }] = await Promise.all([
    getServerI18n(),
    requireActor("/account/deliveries"),
    params,
  ]);
  const shipment = await getBuyerShipment(actor.id, shipmentId);
  if (!shipment) notFound();

  const feeView = await getDeliveryFeeView(shipment.id);

  const latestAssignment = shipment.assignments[0] ?? null;
  const activeAssignment = latestAssignment?.isActive ? latestAssignment : null;
  // The latest attempt is only displayed once the shipment is done with it: a lapsed or
  // declined offer while we are still searching is not "who is delivering".
  const assignment =
    activeAssignment ?? (shipment.status === "DELIVERED" ? latestAssignment : null);
  const courier = assignment?.courier ?? null;
  const company = assignment?.company ?? null;
  // Prefer the vehicle stamped on the shipment; fall back to the courier's own active vehicle.
  const vehicle = buyerVehicle(shipment.vehicle, courier?.vehicles[0]);
  // Only coordinates that are actually stored come back. No route is ever guessed.
  const mapPoints = shipmentMapPoints({
    pickupLatitude: shipment.pickupLatitude,
    pickupLongitude: shipment.pickupLongitude,
    dropoffLatitude: shipment.dropoffLatitude,
    dropoffLongitude: shipment.dropoffLongitude,
    courier,
  });
  const canCancel = CANCELLABLE.includes(shipment.status);

  const isStorePickup = shipment.deliveryMethod === "STORE_PICKUP";
  const isIndependent = shipment.providerType === "SUPPLYHUB_COURIER";
  const matchingOpen =
    isIndependent &&
    !activeAssignment &&
    (shipment.status === "PENDING" || shipment.status === "READY_FOR_PICKUP");

  const dropoffPoint = mapPoints.find((point) => point.id === "dropoff") ?? null;
  const courierPosition = courierLastKnownPosition(courier);
  const completionProof = shipment.proofs.find((proof) => proof.type === "OTP") ?? null;
  const now = new Date();
  const locationFresh = courier ? isLocationFresh(courier.lastLocationAt, now) : false;
  const eta =
    courierPosition && dropoffPoint && IN_DELIVERY.includes(shipment.status)
      ? Math.max(1, Math.round(etaMinutes(haversineKm(courierPosition, dropoffPoint))))
      : null;

  const sellerConfirmed = shipment.pickupConfirmations.some((row) => row.party === "SELLER");
  const courierConfirmed = shipment.pickupConfirmations.some((row) => row.party === "COURIER");
  const showHandover =
    isIndependent &&
    (shipment.pickupConfirmations.length > 0 || shipment.status === "ARRIVED_AT_PICKUP");

  const showDisputes = !shipment.deliveredAt && shipment.status !== "CANCELLED";

  return (
    <div>
      <Link
        href="/account/deliveries"
        className="inline-flex items-center gap-1.5 rounded-sm text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        {t("delivery.buyer.title")}
      </Link>

      <div className="mt-6 flex flex-wrap items-end justify-between gap-4 border-b border-border pb-8">
        <div className="min-w-0">
          <p className="eyebrow text-muted-foreground">{t("delivery.buyer.detailEyebrow")}</p>
          <h1 className="mt-3 font-mono text-2xl font-semibold tracking-[-0.01em] break-all tabular-nums sm:text-3xl">
            {shipment.shipmentNumber}
          </h1>
          <p className="mt-3 text-sm text-muted-foreground">
            {t("delivery.buyer.lineSummary", {
              vendor: shipment.vendor.name,
              order: shipment.order.orderNumber,
              date: formatDate(shipment.createdAt),
            })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ShipmentStatusBadge status={shipment.status} t={t} />
          {shipment.trackingNumber ? <Badge tone="neutral">{shipment.trackingNumber}</Badge> : null}
          <RefreshTrackingButton />
        </div>
      </div>

      <TrackingAutoRefresh active={ACTIVE.includes(shipment.status)} />

      <div className="mt-6 space-y-3">
        {matchingOpen ? (
          <Notice tone="info">
            <span className="font-medium">{t("delivery.buyer.matchingTitle")}</span>
            <span className="mt-0.5 block text-xs leading-5">
              {t("delivery.buyer.matchingBody")}
            </span>
          </Notice>
        ) : null}
        {shipment.status === "DELIVERED" && shipment.deliveredAt ? (
          <Notice tone="success">
            {t("delivery.buyer.deliveredNotice", { date: formatDate(shipment.deliveredAt) })}
          </Notice>
        ) : null}
        {shipment.status === "CANCELLED" && shipment.cancelledAt ? (
          <Notice tone="danger">
            {t("delivery.buyer.cancelledNotice", { date: formatDate(shipment.cancelledAt) })}
          </Notice>
        ) : null}
        {shipment.status === "RETURNED" && shipment.returnedAt ? (
          <Notice tone="warning">
            {t("delivery.buyer.returnedNotice", { date: formatDate(shipment.returnedAt) })}
          </Notice>
        ) : null}
        <p className="text-xs text-muted-foreground">
          {t("delivery.buyer.updatedAt", { date: formatDate(shipment.updatedAt) })}
          {" · "}
          <Link
            href={`/orders/${shipment.order.orderNumber}`}
            className="underline underline-offset-4 hover:text-foreground"
          >
            {t("delivery.buyer.viewOrder")}
          </Link>
        </p>
        {ACTIVE.includes(shipment.status) ? (
          <p className="text-xs text-muted-foreground">{t("delivery.buyer.autoRefreshNote")}</p>
        ) : null}
      </div>

      <div className="mt-6 grid items-start gap-6 xl:grid-cols-[1.15fr_0.85fr] xl:gap-10">
        <div className="space-y-6">
          <section
            aria-labelledby="tracking-heading"
            className="rounded-xl border border-border bg-surface p-6 sm:p-8"
          >
            <h2 id="tracking-heading" className="eyebrow text-muted-foreground">
              {t("delivery.common.timeline")}
            </h2>
            <div className="mt-5">
              <ShipmentTimeline
                events={shipment.statusHistory}
                t={t}
                formatDate={formatDate}
                emptyLabel={t("delivery.common.noTimeline")}
              />
            </div>
          </section>

          <section
            aria-labelledby="items-heading"
            className="rounded-xl border border-border bg-surface p-6 sm:p-8"
          >
            <div className="flex items-center gap-2">
              <Package className="size-4 text-muted-foreground" aria-hidden="true" />
              <h2 id="items-heading" className="eyebrow text-muted-foreground">
                {t("delivery.common.items")}
              </h2>
            </div>
            <ul className="mt-4 divide-y divide-border">
              {shipment.items.map((item, index) => (
                <li
                  key={`${item.orderItem.sku}-${index}`}
                  className="flex justify-between gap-4 py-2.5 text-sm"
                >
                  <span className="min-w-0">
                    <span className="block font-medium">{item.orderItem.productName}</span>
                    <span className="text-xs text-muted-foreground">{item.orderItem.sku}</span>
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {t("delivery.common.quantity", { count: item.quantity })}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-sm text-muted-foreground">
              {t("delivery.common.deliveryFee")}:{" "}
              <span className="font-medium text-foreground tabular-nums">
                {formatMoney(decimalToCents(shipment.deliveryFee), shipment.currency)}
              </span>
            </p>
          </section>
        </div>

        <div className="space-y-6">
          {!isStorePickup && shipment.status !== "DELIVERED" ? (
            <section
              aria-labelledby="eta-heading"
              className="rounded-xl border border-border bg-surface p-6 sm:p-8"
            >
              <div className="flex items-center gap-2">
                <Clock3 className="size-4 text-muted-foreground" aria-hidden="true" />
                <h2 id="eta-heading" className="eyebrow text-muted-foreground">
                  {t("delivery.buyer.etaHeading")}
                </h2>
              </div>
              <p className="mt-3 font-display text-lg font-medium tabular-nums">
                {eta !== null
                  ? t("delivery.buyer.etaValue", { minutes: eta })
                  : t("delivery.buyer.etaUnavailable")}
              </p>
              {courier?.lastLocationAt ? (
                <p className="mt-2 text-xs text-muted-foreground">
                  {t("delivery.buyer.locationUpdated", {
                    time: `${formatDate(courier.lastLocationAt)} ${formatTime(courier.lastLocationAt)}`,
                  })}
                </p>
              ) : null}
              {courierPosition && !locationFresh ? (
                <p className="mt-1 text-xs leading-5 text-clay">
                  {t("delivery.buyer.locationStale")}
                </p>
              ) : null}
            </section>
          ) : null}

          {isStorePickup ? (
            <section
              aria-labelledby="store-heading"
              className="rounded-xl border border-border bg-surface p-6 sm:p-8"
            >
              <div className="flex items-center gap-2">
                <Package className="size-4 text-muted-foreground" aria-hidden="true" />
                <h2 id="store-heading" className="eyebrow text-muted-foreground">
                  {t("delivery.buyer.storePickupTitle")}
                </h2>
              </div>
              <p className="mt-3 text-sm leading-6 text-muted-foreground">
                {t("delivery.buyer.storePickupBody")}
              </p>
            </section>
          ) : (
            <BuyerCourierCard
              shipmentNumber={shipment.shipmentNumber}
              providerLabel={t(PROVIDER_TYPE_LABEL_KEYS[shipment.providerType])}
              courier={
                courier
                  ? {
                      name: courier.legalName,
                      phone: courier.phone,
                      availability: courier.availability,
                      region: courier.region,
                      district: courier.district,
                    }
                  : null
              }
              company={company ? { name: company.name, phone: company.phone } : null}
              vehicle={vehicle}
              points={mapPoints.map((point) => ({
                id: point.id,
                latitude: point.latitude,
                longitude: point.longitude,
                observedAt: point.observedAt ? point.observedAt.toISOString() : null,
              }))}
            />
          )}

          {showHandover ? (
            <section
              aria-labelledby="handover-heading"
              className="rounded-xl border border-border bg-surface p-6 sm:p-8"
            >
              <h2 id="handover-heading" className="eyebrow text-muted-foreground">
                {t("delivery.buyer.handoverTitle")}
              </h2>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">
                {t("delivery.buyer.handoverBody")}
              </p>
              <ul className="mt-4 space-y-2 text-sm">
                <li className="flex items-center justify-between gap-3">
                  <span>{t("delivery.buyer.handoverSeller")}</span>
                  <span className={sellerConfirmed ? "font-medium" : "text-muted-foreground"}>
                    {sellerConfirmed
                      ? t("delivery.buyer.handoverConfirmed")
                      : t("delivery.buyer.handoverPending")}
                  </span>
                </li>
                <li className="flex items-center justify-between gap-3">
                  <span>{t("delivery.buyer.handoverCourier")}</span>
                  <span className={courierConfirmed ? "font-medium" : "text-muted-foreground"}>
                    {courierConfirmed
                      ? t("delivery.buyer.handoverConfirmed")
                      : t("delivery.buyer.handoverPending")}
                  </span>
                </li>
              </ul>
            </section>
          ) : null}

          <section
            aria-labelledby="pickup-heading"
            className="rounded-xl border border-border bg-surface p-6 sm:p-8"
          >
            <div className="flex items-center gap-2">
              <Package className="size-4 text-muted-foreground" aria-hidden="true" />
              <h2 id="pickup-heading" className="eyebrow text-muted-foreground">
                {t("delivery.common.pickup")}
              </h2>
            </div>
            <div className="mt-4 space-y-1 text-sm leading-6">
              <p className="font-medium">{shipment.pickupName}</p>
              <p>
                {[shipment.pickupCity, shipment.pickupRegion].filter(Boolean).join(", ") ||
                  shipment.pickupCountryCode}
              </p>
              {shipment.readyForPickupAt ? (
                <p className="pt-1 text-muted-foreground">
                  {t("delivery.buyer.readyForPickupAt", {
                    date: formatDate(shipment.readyForPickupAt),
                    time: formatTime(shipment.readyForPickupAt),
                  })}
                </p>
              ) : null}
              {shipment.pickedUpAt ? (
                <p className="text-muted-foreground">
                  {t("delivery.buyer.pickedUpAt", {
                    date: formatDate(shipment.pickedUpAt),
                    time: formatTime(shipment.pickedUpAt),
                  })}
                </p>
              ) : null}
              <p className="pt-2 text-xs leading-5 text-muted-foreground">
                {t("delivery.buyer.pickupAreaNote")}
              </p>
            </div>
          </section>

          <section
            aria-labelledby="dropoff-heading"
            className="rounded-xl border border-border bg-surface p-6 sm:p-8"
          >
            <div className="flex items-center gap-2">
              <MapPin className="size-4 text-muted-foreground" aria-hidden="true" />
              <h2 id="dropoff-heading" className="eyebrow text-muted-foreground">
                {t("delivery.common.dropoff")}
              </h2>
            </div>
            <address className="mt-4 space-y-0.5 text-sm leading-6 not-italic">
              <p className="font-medium">{shipment.recipientName}</p>
              <p>{shipment.dropoffAddressLine1}</p>
              {shipment.dropoffAddressLine2 ? <p>{shipment.dropoffAddressLine2}</p> : null}
              <p>
                {shipment.dropoffCity}
                {shipment.dropoffRegion ? `, ${shipment.dropoffRegion}` : ""}
              </p>
              <p>{shipment.dropoffCountryCode}</p>
              {shipment.deliveryInstructions ? (
                <p className="pt-2 text-muted-foreground">{shipment.deliveryInstructions}</p>
              ) : null}
            </address>
          </section>

          {feeView ? (
            <section
              aria-labelledby="fee-heading"
              className="rounded-xl border border-border bg-surface p-6 sm:p-8"
            >
              <div className="flex items-center gap-2">
                <Banknote className="size-4 text-muted-foreground" aria-hidden="true" />
                <h2 id="fee-heading" className="eyebrow text-muted-foreground">
                  {t("delivery.buyer.feeTitle")}
                </h2>
              </div>
              <div className="mt-4 space-y-1.5 text-sm leading-6">
                <p>
                  {t("delivery.buyer.feeExpected")}:{" "}
                  <span className="font-medium tabular-nums">
                    {formatMoney(decimalToCents(feeView.expectedFee), feeView.currency)}
                  </span>
                </p>
                {feeView.collectionMethods.length > 0 ? (
                  <p className="text-muted-foreground">
                    {t("delivery.buyer.feeInstructions")}:{" "}
                    {feeView.collectionMethods
                      .map((method) => t(`delivery.fee.methods.${method}`))
                      .join(", ")}
                  </p>
                ) : null}
                {feeView.actualFee !== null ? (
                  <p>
                    {t("delivery.buyer.feeActual")}:{" "}
                    <span className="font-medium tabular-nums">
                      {formatMoney(decimalToCents(feeView.actualFee), feeView.currency)}
                    </span>
                    {feeView.collectionMethod ? (
                      <span className="text-muted-foreground">
                        {" · "}
                        {t(`delivery.fee.methods.${feeView.collectionMethod}`)}
                      </span>
                    ) : null}
                  </p>
                ) : null}
                <p className="text-xs leading-5 text-muted-foreground">
                  {t("delivery.buyer.feePayDirect")}
                </p>
                {feeView.actualFee !== null ? (
                  <p className="text-xs leading-5 text-muted-foreground">
                    {feeView.confirmed
                      ? t("delivery.buyer.feeConfirmed")
                      : t("delivery.buyer.feeUnconfirmed")}
                  </p>
                ) : null}
              </div>
            </section>
          ) : null}

          {isIndependent &&
          (shipment.status === "ARRIVED_AT_DESTINATION" ||
            shipment.status === "DELIVERED" ||
            completionProof) ? (
            <section
              aria-labelledby="completion-code-heading"
              className="rounded-xl border border-border bg-surface p-6 sm:p-8"
            >
              <div className="flex items-center gap-2">
                <KeyRound className="size-4 text-muted-foreground" aria-hidden="true" />
                <h2 id="completion-code-heading" className="eyebrow text-muted-foreground">
                  {t("delivery.buyer.codeTitle")}
                </h2>
              </div>
              <div className="mt-4 space-y-2 text-sm leading-6">
                {completionProof?.otpVerifiedAt ? (
                  <>
                    <p>
                      {t("delivery.buyer.codeVerified", {
                        date: formatDate(completionProof.otpVerifiedAt),
                      })}
                    </p>
                    <p className="text-xs leading-5 text-muted-foreground">
                      {t("delivery.buyer.codeVerifiedNoDate")}
                    </p>
                  </>
                ) : completionProof ? (
                  <p>{t("delivery.buyer.codeActive")}</p>
                ) : (
                  <p>{t("delivery.buyer.codePending")}</p>
                )}
              </div>
            </section>
          ) : null}

          {shipment.failureReason ? (
            <section className="rounded-xl border border-danger/30 bg-danger/5 p-6 text-sm">
              <p className="font-medium text-danger">{t("delivery.common.failure")}</p>
              <p className="mt-1 text-muted-foreground">
                {t(`delivery.reasons.${shipment.failureReason}`)}
              </p>
              {shipment.failureNote ? (
                <p className="mt-1 text-muted-foreground">{shipment.failureNote}</p>
              ) : null}
            </section>
          ) : null}

          {showDisputes ? (
            <section
              aria-labelledby="disputes-heading"
              className="rounded-xl border border-border bg-surface p-6 sm:p-8"
            >
              <div className="flex items-center gap-2">
                <Flag className="size-4 text-muted-foreground" aria-hidden="true" />
                <h2 id="disputes-heading" className="eyebrow text-muted-foreground">
                  {t("delivery.buyer.disputesHeading")}
                </h2>
              </div>
              {shipment.disputes.length === 0 ? (
                <p className="mt-3 text-sm text-muted-foreground">
                  {t("delivery.buyer.disputeEmpty")}
                </p>
              ) : (
                <ul className="mt-4 space-y-3">
                  {shipment.disputes.map((dispute) => (
                    <li key={dispute.id} className="rounded-lg border border-border p-3 text-sm">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone={disputeTone(dispute.status)}>
                          {t(`delivery.statuses.dispute.${dispute.status}`)}
                        </Badge>
                        <Badge tone="neutral">
                          {t(`delivery.statuses.disputeParty.${dispute.party}`)}
                        </Badge>
                        <span className="text-xs text-muted-foreground">
                          {formatDate(dispute.createdAt)}
                        </span>
                      </div>
                      <p className="mt-2 font-medium">{dispute.reason}</p>
                      {dispute.detail ? (
                        <p className="mt-0.5 text-xs text-muted-foreground">{dispute.detail}</p>
                      ) : null}
                      {dispute.resolution ? (
                        <p className="mt-1.5 text-xs text-muted-foreground">
                          {t("delivery.buyer.disputeResolution")}: {dispute.resolution}
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-4 text-sm font-medium">{t("delivery.buyer.disputeTitle")}</p>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                {t("delivery.buyer.disputeHint")}
              </p>
              <ActionForm
                action={openShipmentDisputeAction}
                submitLabel={t("delivery.dispute.open")}
                pendingLabel={t("delivery.common.saving")}
                variant="secondary"
                buttonClassName="mt-4"
              >
                <input type="hidden" name="shipmentId" value={shipment.id} />
                <Field label={t("delivery.dispute.reasonLabel")} htmlFor="buyer-dispute-reason">
                  <Input id="buyer-dispute-reason" name="reason" maxLength={500} required />
                </Field>
                <Field label={t("delivery.dispute.detailLabel")} htmlFor="buyer-dispute-detail">
                  <Input id="buyer-dispute-detail" name="detail" maxLength={2000} />
                </Field>
              </ActionForm>
            </section>
          ) : null}

          {canCancel ? (
            <section className="rounded-xl border border-border bg-surface p-6 sm:p-8">
              <h2 className="eyebrow text-muted-foreground">{t("delivery.common.cancel")}</h2>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">
                {t("delivery.buyer.cancelHint")}
              </p>
              <ActionForm
                action={cancelShipmentAction}
                submitLabel={t("delivery.buyer.cancelSubmit")}
                pendingLabel={t("delivery.common.saving")}
                variant="secondary"
                buttonClassName="mt-4"
              >
                <input type="hidden" name="shipmentId" value={shipment.id} />
                <Field label={t("delivery.common.reason")} htmlFor="cancel-reason">
                  <Input id="cancel-reason" name="reason" required minLength={3} maxLength={500} />
                </Field>
              </ActionForm>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}

async function ShipmentSkeleton() {
  const { t } = await getServerI18n();
  return (
    <div>
      <div role="status" aria-label={t("common.loading")}>
        <Skeleton className="h-3 w-24" />
        <Skeleton className="mt-4 h-10 w-80 max-w-full" />
        <div className="mt-6 grid gap-6 xl:grid-cols-[1.15fr_0.85fr]">
          <Skeleton className="h-72 w-full rounded-xl" />
          <Skeleton className="h-72 w-full rounded-xl" />
        </div>
      </div>
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
