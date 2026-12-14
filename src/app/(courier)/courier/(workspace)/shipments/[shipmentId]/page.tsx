import type { Metadata } from "next";
import {
  AlertTriangle,
  ClipboardCheck,
  MapPin,
  Navigation,
  Package,
  Phone,
  Scale,
  ShieldCheck,
  Store,
} from "lucide-react";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import type { ReactNode } from "react";

import { ActionForm } from "@/components/delivery/action-form";
import { CourierGpsStatus, LocateFields } from "@/components/delivery/courier-location";
import { CourierStageTracker } from "@/components/delivery/courier-stage-tracker";
import { CourierBackLink } from "@/components/delivery/courier-ui";
import { ShipmentLocationMap } from "@/components/delivery/shipment-location-map";
import { ShipmentStatusBadge } from "@/components/delivery/shipment-status-badge";
import { ShipmentTimeline } from "@/components/delivery/shipment-timeline";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  confirmCourierReceiptAction,
  openShipmentDisputeAction,
  recordDeliveryFeeAction,
  requestCompletionOtpAction,
  transitionShipmentAction,
  verifyOtpAndCompleteAction,
} from "@/features/delivery/actions";
import { isClosedDelivery, navigationTarget } from "@/features/delivery/courier-stages";
import { getCourierShipment } from "@/server/delivery/queries";
import { shipmentMapPoints } from "@/features/delivery/shipment-location";
import { canTransition } from "@/server/delivery/transitions";
import { requireApprovedCourier } from "@/server/auth/guards";
import { getServerI18n } from "@/i18n/server";
import type { ShipmentStatus } from "@/generated/prisma/enums";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.courier.shipmentTitle"),
    description: t("delivery.courier.intro"),
    robots: { index: false, follow: false },
  };
}

const COURIER_STEPS: readonly { to: ShipmentStatus; labelKey: string }[] = [
  { to: "ARRIVED_AT_PICKUP", labelKey: "delivery.courier.actionArrived" },
  { to: "IN_TRANSIT", labelKey: "delivery.courier.actionInTransit" },
  { to: "OUT_FOR_DELIVERY", labelKey: "delivery.courier.actionOutForDelivery" },
  { to: "ARRIVED_AT_DESTINATION", labelKey: "delivery.courier.actionArrivedDestination" },
];

/** Reaching the seller closes stage one; everything after the parcel is loaded belongs to stage three. */
const PICKUP_STEP: ShipmentStatus = "ARRIVED_AT_PICKUP";

const FAILURE_REASONS = [
  "BUYER_UNAVAILABLE",
  "INCORRECT_ADDRESS",
  "BUYER_REFUSED",
  "UNREACHABLE_DESTINATION",
  "PACKAGE_DAMAGED",
  "PACKAGE_LOST",
  "OTHER",
] as const;

const LIVE_STATUSES: readonly ShipmentStatus[] = [
  "PICKED_UP",
  "IN_TRANSIT",
  "OUT_FOR_DELIVERY",
  "ARRIVED_AT_DESTINATION",
];

function mapsLink(point: { latitude: number; longitude: number } | null): string | null {
  if (!point) return null;
  return `https://www.google.com/maps/dir/?api=1&destination=${point.latitude},${point.longitude}`;
}

export default function CourierShipmentPage(props: PageProps<"/courier/shipments/[shipmentId]">) {
  return (
    <Suspense fallback={<ShipmentSkeleton />}>
      <ShipmentContent params={props.params} />
    </Suspense>
  );
}

async function ShipmentContent({
  params,
}: {
  params: PageProps<"/courier/shipments/[shipmentId]">["params"];
}) {
  const [{ t, formatDate, formatCurrency }, { courierId }, { shipmentId }] = await Promise.all([
    getServerI18n(),
    requireApprovedCourier("/courier"),
    params,
  ]);
  const shipment = await getCourierShipment(courierId, shipmentId);
  if (!shipment) notFound();

  const isIndependent = shipment.providerType === "SUPPLYHUB_COURIER";
  const context = { isSellerDelivery: false, isStorePickup: false };
  const steps = COURIER_STEPS.filter((rule) =>
    canTransition(shipment.status, rule.to, "COURIER", context),
  );
  const pickupSteps = steps.filter((rule) => rule.to === PICKUP_STEP);
  const transitSteps = steps.filter((rule) => rule.to !== PICKUP_STEP);
  const canFail = canTransition(shipment.status, "FAILED", "COURIER", context);

  const sellerConfirmed = shipment.pickupConfirmations.some((row) => row.party === "SELLER");
  const courierConfirmed = shipment.pickupConfirmations.some((row) => row.party === "COURIER");
  const handoverOpen = isIndependent && shipment.status === "ARRIVED_AT_PICKUP";

  const fee = shipment.deliveryFeeRecord;
  const feeRecorded = Boolean(fee?.actualFee != null && fee.collectionMethod);
  const completionOpen = isIndependent && shipment.status === "ARRIVED_AT_DESTINATION";
  const latestProof = shipment.proofs[0] ?? null;
  const canEnterCode = completionOpen && feeRecorded && latestProof && !latestProof.otpVerifiedAt;
  const awaitingArrival = isIndependent && shipment.status === "OUT_FOR_DELIVERY";

  const pickupPoint =
    shipment.pickupLatitude != null && shipment.pickupLongitude != null
      ? { latitude: Number(shipment.pickupLatitude), longitude: Number(shipment.pickupLongitude) }
      : null;
  const dropoffPoint =
    shipment.dropoffLatitude != null && shipment.dropoffLongitude != null
      ? { latitude: Number(shipment.dropoffLatitude), longitude: Number(shipment.dropoffLongitude) }
      : null;
  const target = navigationTarget(shipment.status);
  const navigationHref = mapsLink(target === "pickup" ? pickupPoint : dropoffPoint);
  const navigationLabel =
    target === "pickup"
      ? t("delivery.courierApp.stages.navigateSeller")
      : t("delivery.courierApp.stages.navigateBuyer");

  const live = LIVE_STATUSES.includes(shipment.status as (typeof LIVE_STATUSES)[number]);
  const active = live && !shipment.deliveredAt;
  const observe = !isClosedDelivery(shipment.status);
  const storedAt = shipment.assignments[0]?.courier?.lastLocationAt?.toISOString() ?? null;

  const mapMarkers = shipmentMapPoints({
    pickupLatitude: shipment.pickupLatitude,
    pickupLongitude: shipment.pickupLongitude,
    dropoffLatitude: shipment.dropoffLatitude,
    dropoffLongitude: shipment.dropoffLongitude,
    courier: shipment.assignments[0]?.courier ?? null,
  }).map((point) => ({
    id: point.id,
    latitude: point.latitude,
    longitude: point.longitude,
    observedAt: point.observedAt ? point.observedAt.toISOString() : null,
  }));

  return (
    <>
      <CourierBackLink
        href="/courier/deliveries"
        label={t("delivery.courierApp.shipment.backToDeliveries")}
      />

      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] break-all tabular-nums sm:text-3xl">
            {shipment.shipmentNumber}
          </h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            {shipment.vendor.name} → {shipment.dropoffCity}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ShipmentStatusBadge status={shipment.status} t={t} />
          <span className="text-xs font-medium tabular-nums">
            {formatCurrency(Number(shipment.deliveryFee) * 100, shipment.currency)}
          </span>
        </div>
      </div>

      <CourierStageTracker status={shipment.status} t={t} className="mb-5" />

      <div className="grid items-start gap-3 lg:grid-cols-[1.1fr_0.9fr]">
        <div className="space-y-3">
          {target === "pickup" ? (
            <Stage
              index="A"
              icon={Store}
              title={t("delivery.courierApp.stages.toSeller")}
              body={
                <>
                  <address className="text-xs leading-5 not-italic">
                    <p className="font-medium">{shipment.pickupName}</p>
                    <p className="text-muted-foreground">{shipment.pickupAddressLine1}</p>
                    {shipment.pickupAddressLine2 ? (
                      <p className="text-muted-foreground">{shipment.pickupAddressLine2}</p>
                    ) : null}
                    {shipment.pickupCity ? (
                      <p className="text-muted-foreground">{shipment.pickupCity}</p>
                    ) : null}
                  </address>

                  {navigationHref ? (
                    <a
                      href={navigationHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-11 items-center gap-2 rounded-md bg-accent px-4 text-sm font-semibold text-accent-foreground transition-colors hover:bg-accent/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
                    >
                      <Navigation className="size-4" aria-hidden="true" />
                      {navigationLabel}
                    </a>
                  ) : (
                    <p className="text-xs leading-5 text-muted-foreground">
                      {t("delivery.courierApp.map.noRoutePoints")}
                    </p>
                  )}

                  {pickupSteps.map((rule) => (
                    <ActionForm
                      key={rule.to}
                      action={transitionShipmentAction}
                      submitLabel={t(rule.labelKey)}
                      pendingLabel={t("delivery.common.saving")}
                      size="md"
                      hideMessage
                    >
                      <input type="hidden" name="shipmentId" value={shipment.id} />
                      <input type="hidden" name="to" value={rule.to} />
                      <LocateFields />
                    </ActionForm>
                  ))}

                  <CourierGpsStatus
                    shipmentId={shipment.id}
                    publish={false}
                    observe={observe}
                    storedAt={storedAt}
                  />
                </>
              }
            />
          ) : null}

          {handoverOpen ? (
            <Stage
              index="B"
              icon={ShieldCheck}
              title={t("delivery.courierApp.stages.handover")}
              body={
                <>
                  <p className="text-xs leading-5 text-muted-foreground">
                    {t("delivery.courier.handoverHint")}
                  </p>
                  <ul className="space-y-1 text-xs">
                    <li className="flex items-center justify-between gap-3">
                      <span>{t("delivery.courier.handoverSeller")}</span>
                      <span
                        className={
                          sellerConfirmed ? "font-medium text-success" : "text-muted-foreground"
                        }
                      >
                        {sellerConfirmed
                          ? t("delivery.courier.handoverConfirmed")
                          : t("delivery.courier.handoverPending")}
                      </span>
                    </li>
                    <li className="flex items-center justify-between gap-3">
                      <span>{t("delivery.courier.handoverCourier")}</span>
                      <span
                        className={
                          courierConfirmed ? "font-medium text-success" : "text-muted-foreground"
                        }
                      >
                        {courierConfirmed
                          ? t("delivery.courier.handoverConfirmed")
                          : t("delivery.courier.handoverPending")}
                      </span>
                    </li>
                  </ul>
                  {!courierConfirmed ? (
                    <ActionForm
                      action={confirmCourierReceiptAction}
                      submitLabel={t("delivery.courier.actionReceived")}
                      pendingLabel={t("delivery.common.saving")}
                      size="md"
                    >
                      <input type="hidden" name="shipmentId" value={shipment.id} />
                      <LocateFields />
                    </ActionForm>
                  ) : null}
                </>
              }
            />
          ) : null}

          {target === "dropoff" ? (
            <Stage
              index="C"
              icon={MapPin}
              title={t("delivery.courierApp.stages.toBuyer")}
              body={
                <>
                  <address className="text-xs leading-5 not-italic">
                    <p className="font-medium">{shipment.recipientName}</p>
                    <p className="text-muted-foreground">{shipment.dropoffAddressLine1}</p>
                    <p className="text-muted-foreground">
                      {shipment.dropoffCity}
                      {shipment.dropoffRegion ? `, ${shipment.dropoffRegion}` : ""}
                    </p>
                    {shipment.deliveryInstructions ? (
                      <p className="pt-1 text-muted-foreground">{shipment.deliveryInstructions}</p>
                    ) : null}
                  </address>

                  {shipment.recipientPhone ? (
                    <a
                      href={`tel:${shipment.recipientPhone}`}
                      className="inline-flex min-h-11 items-center gap-2 rounded-md border border-border bg-surface px-4 text-sm font-medium transition-colors hover:border-border-strong hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                      <Phone className="size-4" aria-hidden="true" />
                      {t("delivery.courierApp.stages.callBuyer")}
                    </a>
                  ) : (
                    <p className="text-xs leading-5 text-muted-foreground">
                      {t("delivery.courierApp.stages.noBuyerPhone")}
                    </p>
                  )}

                  {navigationHref ? (
                    <a
                      href={navigationHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-11 items-center gap-2 rounded-md bg-accent px-4 text-sm font-semibold text-accent-foreground transition-colors hover:bg-accent/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
                    >
                      <Navigation className="size-4" aria-hidden="true" />
                      {navigationLabel}
                    </a>
                  ) : null}

                  {transitSteps.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {transitSteps.map((rule) => (
                        <ActionForm
                          key={rule.to}
                          action={transitionShipmentAction}
                          submitLabel={t(rule.labelKey)}
                          pendingLabel={t("delivery.common.saving")}
                          variant={rule.to === "ARRIVED_AT_DESTINATION" ? "accent" : "secondary"}
                          size="md"
                          hideMessage
                        >
                          <input type="hidden" name="shipmentId" value={shipment.id} />
                          <input type="hidden" name="to" value={rule.to} />
                          <LocateFields />
                        </ActionForm>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      {t("delivery.common.noActions")}
                    </p>
                  )}

                  {awaitingArrival ? (
                    <p className="text-xs leading-5 text-muted-foreground">
                      {t("delivery.courier.arrivalRequiredHint")}
                    </p>
                  ) : null}

                  <CourierGpsStatus
                    shipmentId={shipment.id}
                    publish={active}
                    observe={observe}
                    storedAt={storedAt}
                  />
                </>
              }
            />
          ) : null}

          {completionOpen ? (
            <Stage
              index="D"
              icon={ClipboardCheck}
              title={t("delivery.courierApp.stages.complete")}
              body={
                <>
                  <p className="text-xs leading-5 text-muted-foreground">
                    {t("delivery.courier.completionHint")}
                  </p>

                  <div className="rounded-xl border border-border/70 bg-surface-sunken/35 p-3">
                    <p className="text-xs font-medium">{t("delivery.courier.feeHeading")}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {t("delivery.courier.feeExpected", {
                        fee: String(fee?.expectedFee ?? shipment.deliveryFee),
                        currency: shipment.currency,
                      })}
                    </p>
                    {fee?.confirmationStatus === "CONFIRMED" ? (
                      <p className="mt-1 text-xs font-medium">
                        {t("delivery.courier.feeConfirmedLine")}
                      </p>
                    ) : (
                      <>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {t("delivery.courier.feePendingLine")}
                        </p>
                        <div className="mt-3">
                          <ActionForm
                            action={recordDeliveryFeeAction}
                            submitLabel={t("delivery.fee.submit")}
                            pendingLabel={t("delivery.common.saving")}
                            variant="secondary"
                            size="md"
                          >
                            <input type="hidden" name="shipmentId" value={shipment.id} />
                            <Field label={t("delivery.fee.actualLabel")} htmlFor="courier-fee">
                              <Input
                                id="courier-fee"
                                name="actualFee"
                                inputMode="decimal"
                                pattern="\d{1,10}(\.\d{1,2})?"
                                defaultValue={fee?.actualFee != null ? String(fee.actualFee) : ""}
                                required
                              />
                            </Field>
                            <Field label={t("delivery.fee.methodLabel")} htmlFor="courier-method">
                              <Select
                                id="courier-method"
                                name="collectionMethod"
                                defaultValue={fee?.collectionMethod ?? "CASH"}
                                required
                              >
                                {(["CASH", "MOBILE_MONEY", "OTHER"] as const).map((method) => (
                                  <option key={method} value={method}>
                                    {t(`delivery.fee.methods.${method}`)}
                                  </option>
                                ))}
                              </Select>
                            </Field>
                            <Field
                              label={t("delivery.fee.referenceLabel")}
                              htmlFor="courier-reference"
                            >
                              <Input
                                id="courier-reference"
                                name="transactionReference"
                                maxLength={120}
                                defaultValue={fee?.transactionReference ?? ""}
                              />
                            </Field>
                            <p className="text-xs leading-5 text-muted-foreground">
                              {t("delivery.fee.payDirectNote")}
                            </p>
                          </ActionForm>
                        </div>
                      </>
                    )}
                  </div>

                  {latestProof?.otpVerifiedAt ? (
                    <p className="text-xs leading-5 text-muted-foreground">
                      {t("delivery.courier.codeVerified")}
                    </p>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-start gap-3">
                        <ActionForm
                          action={requestCompletionOtpAction}
                          submitLabel={t("delivery.courier.requestCode")}
                          pendingLabel={t("delivery.common.sending")}
                          variant="secondary"
                          size="md"
                          hideMessage
                        >
                          <input type="hidden" name="shipmentId" value={shipment.id} />
                        </ActionForm>
                        <p className="max-w-sm text-xs leading-5 text-muted-foreground">
                          {t("delivery.courier.sendCodeHint")}
                        </p>
                      </div>

                      {canEnterCode && latestProof ? (
                        <ActionForm
                          action={verifyOtpAndCompleteAction}
                          submitLabel={t("delivery.common.confirmDelivery")}
                          pendingLabel={t("delivery.common.saving")}
                          size="md"
                          className="mt-1"
                        >
                          <input type="hidden" name="shipmentId" value={shipment.id} />
                          <input type="hidden" name="proofId" value={latestProof.id} />
                          <Field label={t("delivery.common.code")} htmlFor="courier-otp">
                            <Input
                              id="courier-otp"
                              name="code"
                              inputMode="numeric"
                              pattern="\d{6}"
                              maxLength={6}
                              required
                              autoComplete="one-time-code"
                            />
                          </Field>
                        </ActionForm>
                      ) : null}
                    </>
                  )}
                </>
              }
            />
          ) : null}

          {canFail || (!shipment.deliveredAt && shipment.status !== "CANCELLED") ? (
            <CourierPanelSection
              icon={AlertTriangle}
              title={t("delivery.courierApp.stages.ifSomethingIsWrong")}
            >
              {canFail ? (
                <ActionForm
                  action={transitionShipmentAction}
                  submitLabel={t("delivery.courier.reportFailure")}
                  pendingLabel={t("delivery.common.saving")}
                  variant="secondary"
                  size="md"
                >
                  <input type="hidden" name="shipmentId" value={shipment.id} />
                  <input type="hidden" name="to" value="FAILED" />
                  <Field label={t("delivery.common.failureReason")} htmlFor="failure-reason">
                    <Select id="failure-reason" name="failureReason" required>
                      {FAILURE_REASONS.map((reason) => (
                        <option key={reason} value={reason}>
                          {t(`delivery.reasons.${reason}`)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label={t("delivery.common.note")} htmlFor="failure-note">
                    <Input id="failure-note" name="note" maxLength={1000} />
                  </Field>
                </ActionForm>
              ) : null}

              {!shipment.deliveredAt && shipment.status !== "CANCELLED" ? (
                <div className="rounded-xl border border-border/70 bg-surface-sunken/40 p-4">
                  <p className="flex items-center gap-2 text-xs font-medium">
                    <Scale className="size-4 text-muted-foreground" aria-hidden="true" />
                    {t("delivery.courier.disputeTitle")}
                  </p>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">
                    {t("delivery.courier.disputeHint")}
                  </p>
                  <ActionForm
                    action={openShipmentDisputeAction}
                    submitLabel={t("delivery.dispute.open")}
                    pendingLabel={t("delivery.common.saving")}
                    variant="secondary"
                    size="md"
                    className="mt-3"
                  >
                    <input type="hidden" name="shipmentId" value={shipment.id} />
                    <Field
                      label={t("delivery.dispute.reasonLabel")}
                      htmlFor="courier-dispute-reason"
                    >
                      <Input id="courier-dispute-reason" name="reason" maxLength={500} required />
                    </Field>
                    <Field
                      label={t("delivery.dispute.detailLabel")}
                      htmlFor="courier-dispute-detail"
                    >
                      <Input id="courier-dispute-detail" name="detail" maxLength={2000} />
                    </Field>
                  </ActionForm>
                </div>
              ) : null}
            </CourierPanelSection>
          ) : null}

          <CourierPanelSection icon={Package} title={t("delivery.common.timeline")}>
            <ShipmentTimeline
              events={shipment.statusHistory}
              t={t}
              formatDate={formatDate}
              emptyLabel={t("delivery.common.noTimeline")}
            />
          </CourierPanelSection>
        </div>

        <div className="space-y-3">
          {mapMarkers.length > 0 ? (
            <CourierPanelSection
              icon={Navigation}
              title={t("delivery.courier.mapHeading")}
              bodyClassName="p-3 sm:p-4"
            >
              <ShipmentLocationMap
                markers={mapMarkers}
                ariaLabel={t("delivery.courier.mapAriaLabel", {
                  number: shipment.shipmentNumber,
                })}
              />
              <p className="mt-3 px-1 text-[0.6875rem] leading-4 text-muted-foreground">
                {t("delivery.courier.mapNote")}
              </p>
            </CourierPanelSection>
          ) : null}

          <CourierPanelSection icon={Store} title={t("delivery.common.pickup")}>
            <address className="space-y-0.5 text-xs leading-5 not-italic">
              <p className="font-medium">{shipment.pickupName}</p>
              <p>{shipment.pickupAddressLine1}</p>
              {shipment.pickupAddressLine2 ? <p>{shipment.pickupAddressLine2}</p> : null}
              {shipment.pickupCity ? <p>{shipment.pickupCity}</p> : null}
            </address>
          </CourierPanelSection>

          <CourierPanelSection icon={MapPin} title={t("delivery.common.dropoff")}>
            <address className="space-y-0.5 text-xs leading-5 not-italic">
              <p className="font-medium">{shipment.recipientName}</p>
              <p>{shipment.dropoffAddressLine1}</p>
              {shipment.dropoffAddressLine2 ? <p>{shipment.dropoffAddressLine2}</p> : null}
              <p>
                {shipment.dropoffCity}
                {shipment.dropoffRegion ? `, ${shipment.dropoffRegion}` : ""}
              </p>
              {shipment.recipientPhone ? (
                <p className="flex items-center gap-2 text-muted-foreground">
                  <Phone className="size-3.5" aria-hidden="true" />
                  <a
                    href={`tel:${shipment.recipientPhone}`}
                    className="rounded hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    {shipment.recipientPhone}
                  </a>
                </p>
              ) : null}
              {shipment.deliveryInstructions ? (
                <p className="pt-2 text-muted-foreground">{shipment.deliveryInstructions}</p>
              ) : null}
            </address>
          </CourierPanelSection>

          {isIndependent ? (
            <CourierPanelSection icon={Package} title={t("delivery.courier.feeHeading")}>
              <dl className="space-y-2 text-xs">
                <Fact
                  label={t("delivery.fee.expectedLabel")}
                  value={formatCurrency(
                    Number(fee?.expectedFee ?? shipment.deliveryFee) * 100,
                    shipment.currency,
                  )}
                />
                <Fact
                  label={t("delivery.fee.actualLabel")}
                  value={
                    fee?.actualFee != null
                      ? formatCurrency(Number(fee.actualFee) * 100, shipment.currency)
                      : "—"
                  }
                />
                <Fact
                  label={t("delivery.fee.methodLabel")}
                  value={
                    fee?.collectionMethod ? t(`delivery.fee.methods.${fee.collectionMethod}`) : "—"
                  }
                />
                <Fact
                  label={t("delivery.fee.statusLabel")}
                  value={
                    fee?.confirmationStatus === "CONFIRMED"
                      ? t("delivery.fee.statusConfirmed")
                      : t("delivery.fee.statusPending")
                  }
                />
              </dl>
            </CourierPanelSection>
          ) : null}

          <CourierPanelSection icon={Package} title={t("delivery.common.items")}>
            <ul className="divide-y divide-border/60">
              {shipment.items.map((item, index) => (
                <li
                  key={`${item.orderItem.sku}-${index}`}
                  className="flex items-start justify-between gap-3 py-2.5 text-xs"
                >
                  <span className="min-w-0">
                    <span className="block font-medium">{item.orderItem.productName}</span>
                    <span className="text-muted-foreground">{item.orderItem.sku}</span>
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {t("delivery.common.quantity", { count: item.quantity })}
                  </span>
                </li>
              ))}
            </ul>
          </CourierPanelSection>
        </div>
      </div>
    </>
  );
}

/** One stage of the delivery, titled with the letter the brief and the road both use. */
function Stage({
  index,
  icon: Icon,
  title,
  body,
}: {
  index: string;
  icon: typeof Package;
  title: string;
  body: ReactNode;
}) {
  return (
    <section className="courier-glass overflow-hidden">
      <div className="flex items-center gap-2.5 border-b border-border/60 px-4 py-3.5">
        <span
          aria-hidden="true"
          className="grid size-6 shrink-0 place-items-center rounded-full border border-accent/50 bg-accent/15 font-mono text-[0.6875rem] font-semibold text-accent"
        >
          {index}
        </span>
        <h2 className="flex items-center gap-2 text-[0.8125rem] font-semibold">
          <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
          {title}
        </h2>
      </div>
      <div className="space-y-3 px-4 py-4">{body}</div>
    </section>
  );
}

function CourierPanelSection({
  icon: Icon,
  title,
  children,
  bodyClassName,
}: {
  icon: typeof Package;
  title: string;
  children: ReactNode;
  bodyClassName?: string;
}) {
  return (
    <section className="courier-glass overflow-hidden">
      <div className="border-b border-border/60 px-4 py-3.5">
        <h2 className="flex items-center gap-2 text-[0.8125rem] font-semibold">
          <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
          {title}
        </h2>
      </div>
      <div className={bodyClassName ?? "space-y-3 px-4 py-4"}>{children}</div>
    </section>
  );
}

function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right font-medium break-words tabular-nums">{value}</dd>
    </div>
  );
}

async function ShipmentSkeleton() {
  const { t } = await getServerI18n();
  return (
    <div role="status" aria-label={t("common.loading")}>
      <Skeleton className="h-3 w-24" />
      <Skeleton className="mt-4 h-8 w-64 max-w-full" />
      <Skeleton className="mt-4 h-12 w-full rounded-xl" />
      <div className="mt-5 grid gap-3 lg:grid-cols-[1.1fr_0.9fr]">
        <Skeleton className="h-80 w-full rounded-xl" />
        <Skeleton className="h-80 w-full rounded-xl" />
      </div>
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
