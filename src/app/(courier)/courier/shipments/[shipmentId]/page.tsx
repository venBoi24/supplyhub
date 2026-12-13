import type { Metadata } from "next";
import {
  ArrowLeft,
  ClipboardCheck,
  MapPin,
  Navigation,
  Package,
  Phone,
  ShieldCheck,
  Truck,
} from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { ActionForm } from "@/components/delivery/action-form";
import { CourierLocationPublisher, LocateFields } from "@/components/delivery/courier-location";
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

  const dropoffLat = shipment.dropoffLatitude != null ? Number(shipment.dropoffLatitude) : null;
  const dropoffLng = shipment.dropoffLongitude != null ? Number(shipment.dropoffLongitude) : null;
  const navigationHref =
    dropoffLat != null && dropoffLng != null
      ? `https://www.google.com/maps/dir/?api=1&destination=${dropoffLat},${dropoffLng}`
      : null;

  const active =
    LIVE_STATUSES.includes(shipment.status as (typeof LIVE_STATUSES)[number]) &&
    !shipment.deliveredAt;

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
      <Link
        href="/courier"
        className="mb-4 inline-flex items-center gap-1.5 rounded-sm text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none"
      >
        <ArrowLeft className="size-3.5" aria-hidden="true" />
        {t("delivery.nav.dashboard")}
      </Link>

      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-mono text-xl font-semibold tracking-[-0.01em] break-all tabular-nums sm:text-2xl">
            {shipment.shipmentNumber}
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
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

      <div className="grid items-start gap-3 lg:grid-cols-[1.1fr_0.9fr]">
        <div className="space-y-3">
          <section className="overflow-hidden rounded-xl border border-border bg-surface">
            <div className="border-b border-border px-4 py-3.5">
              <h2 className="text-[0.8125rem] font-semibold">{t("delivery.common.actions")}</h2>
            </div>
            <div className="space-y-4 px-4 py-4">
              <CourierLocationPublisher shipmentId={shipment.id} active={active} />

              {steps.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {steps.map((rule) => (
                    <ActionForm
                      key={rule.to}
                      action={transitionShipmentAction}
                      submitLabel={t(rule.labelKey)}
                      pendingLabel={t("delivery.common.saving")}
                      hideMessage
                    >
                      <input type="hidden" name="shipmentId" value={shipment.id} />
                      <input type="hidden" name="to" value={rule.to} />
                      <LocateFields />
                    </ActionForm>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">{t("delivery.common.noActions")}</p>
              )}

              {awaitingArrival ? (
                <p className="text-xs leading-5 text-muted-foreground">
                  {t("delivery.courier.arrivalRequiredHint")}
                </p>
              ) : null}

              {navigationHref ? (
                <a
                  href={navigationHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-2 text-xs font-medium transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <Navigation className="size-3.5" aria-hidden="true" />
                  {t("delivery.courier.navigate")}
                </a>
              ) : null}

              {handoverOpen ? (
                <div className="rounded-lg border border-border bg-surface-muted/40 p-4">
                  <p className="flex items-center gap-2 text-xs font-medium">
                    <ShieldCheck className="size-4 text-muted-foreground" aria-hidden="true" />
                    {t("delivery.courier.handoverTitle")}
                  </p>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">
                    {t("delivery.courier.handoverHint")}
                  </p>
                  <ul className="mt-3 space-y-1 text-xs">
                    <li className="flex items-center justify-between gap-3">
                      <span>{t("delivery.courier.handoverSeller")}</span>
                      <span className={sellerConfirmed ? "font-medium" : "text-muted-foreground"}>
                        {sellerConfirmed
                          ? t("delivery.courier.handoverConfirmed")
                          : t("delivery.courier.handoverPending")}
                      </span>
                    </li>
                    <li className="flex items-center justify-between gap-3">
                      <span>{t("delivery.courier.handoverCourier")}</span>
                      <span className={courierConfirmed ? "font-medium" : "text-muted-foreground"}>
                        {courierConfirmed
                          ? t("delivery.courier.handoverConfirmed")
                          : t("delivery.courier.handoverPending")}
                      </span>
                    </li>
                  </ul>
                  {!courierConfirmed ? (
                    <div className="mt-3">
                      <ActionForm
                        action={confirmCourierReceiptAction}
                        submitLabel={t("delivery.courier.actionReceived")}
                        pendingLabel={t("delivery.common.saving")}
                      >
                        <input type="hidden" name="shipmentId" value={shipment.id} />
                        <LocateFields />
                      </ActionForm>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {completionOpen ? (
                <div className="rounded-lg border border-border bg-surface-muted/40 p-4">
                  <p className="flex items-center gap-2 text-xs font-medium">
                    <ClipboardCheck className="size-4 text-muted-foreground" aria-hidden="true" />
                    {t("delivery.courier.completionTitle")}
                  </p>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">
                    {t("delivery.courier.completionHint")}
                  </p>

                  <div className="mt-3 rounded-md border border-border bg-surface p-3">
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

                  <div className="mt-3 flex flex-wrap items-start gap-3">
                    <ActionForm
                      action={requestCompletionOtpAction}
                      submitLabel={t("delivery.courier.requestCode")}
                      pendingLabel={t("delivery.common.sending")}
                      variant="secondary"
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
                      className="mt-3"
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
                </div>
              ) : null}

              {canFail ? (
                <ActionForm
                  action={transitionShipmentAction}
                  submitLabel={t("delivery.courier.reportFailure")}
                  pendingLabel={t("delivery.common.saving")}
                  variant="secondary"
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
                <div className="rounded-lg border border-border bg-surface-muted/40 p-4">
                  <p className="text-xs font-medium">{t("delivery.courier.disputeTitle")}</p>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">
                    {t("delivery.courier.disputeHint")}
                  </p>
                  <ActionForm
                    action={openShipmentDisputeAction}
                    submitLabel={t("delivery.dispute.open")}
                    pendingLabel={t("delivery.common.saving")}
                    variant="secondary"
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
            </div>
          </section>

          <section className="overflow-hidden rounded-xl border border-border bg-surface">
            <div className="border-b border-border px-4 py-3.5">
              <h2 className="text-[0.8125rem] font-semibold">{t("delivery.common.timeline")}</h2>
            </div>
            <div className="px-4 py-4">
              <ShipmentTimeline
                events={shipment.statusHistory}
                t={t}
                formatDate={formatDate}
                emptyLabel={t("delivery.common.noTimeline")}
              />
            </div>
          </section>
        </div>

        <div className="space-y-3">
          {mapMarkers.length > 0 ? (
            <section className="overflow-hidden rounded-xl border border-border bg-surface">
              <div className="border-b border-border px-4 py-3.5">
                <h2 className="flex items-center gap-2 text-[0.8125rem] font-semibold">
                  <Navigation className="size-4 text-muted-foreground" aria-hidden="true" />
                  {t("delivery.courier.mapHeading")}
                </h2>
              </div>
              <div className="px-4 py-4">
                <ShipmentLocationMap
                  markers={mapMarkers}
                  ariaLabel={t("delivery.courier.mapAriaLabel", {
                    number: shipment.shipmentNumber,
                  })}
                />
                <p className="mt-3 text-xs leading-5 text-muted-foreground">
                  {t("delivery.courier.mapNote")}
                </p>
              </div>
            </section>
          ) : null}

          <section className="overflow-hidden rounded-xl border border-border bg-surface">
            <div className="border-b border-border px-4 py-3.5">
              <h2 className="flex items-center gap-2 text-[0.8125rem] font-semibold">
                <Truck className="size-4 text-muted-foreground" aria-hidden="true" />
                {t("delivery.common.pickup")}
              </h2>
            </div>
            <address className="space-y-0.5 px-4 py-4 text-xs leading-5 not-italic">
              <p className="font-medium">{shipment.pickupName}</p>
              <p>{shipment.pickupAddressLine1}</p>
              {shipment.pickupAddressLine2 ? <p>{shipment.pickupAddressLine2}</p> : null}
              {shipment.pickupCity ? <p>{shipment.pickupCity}</p> : null}
            </address>
          </section>

          <section className="overflow-hidden rounded-xl border border-border bg-surface">
            <div className="border-b border-border px-4 py-3.5">
              <h2 className="flex items-center gap-2 text-[0.8125rem] font-semibold">
                <MapPin className="size-4 text-muted-foreground" aria-hidden="true" />
                {t("delivery.common.dropoff")}
              </h2>
            </div>
            <address className="space-y-0.5 px-4 py-4 text-xs leading-5 not-italic">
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
                  {shipment.recipientPhone}
                </p>
              ) : null}
              {shipment.deliveryInstructions ? (
                <p className="pt-2 text-muted-foreground">{shipment.deliveryInstructions}</p>
              ) : null}
            </address>
          </section>

          {isIndependent ? (
            <section className="overflow-hidden rounded-xl border border-border bg-surface">
              <div className="border-b border-border px-4 py-3.5">
                <h2 className="text-[0.8125rem] font-semibold">
                  {t("delivery.courier.feeHeading")}
                </h2>
              </div>
              <dl className="space-y-2 px-4 py-4 text-xs">
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-muted-foreground">{t("delivery.fee.expectedLabel")}</dt>
                  <dd className="tabular-nums">
                    {formatCurrency(
                      Number(fee?.expectedFee ?? shipment.deliveryFee) * 100,
                      shipment.currency,
                    )}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-muted-foreground">{t("delivery.fee.actualLabel")}</dt>
                  <dd className="tabular-nums">
                    {fee?.actualFee != null
                      ? formatCurrency(Number(fee.actualFee) * 100, shipment.currency)
                      : "—"}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-muted-foreground">{t("delivery.fee.methodLabel")}</dt>
                  <dd>
                    {fee?.collectionMethod
                      ? t(`delivery.fee.methods.${fee.collectionMethod}`)
                      : "—"}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-muted-foreground">{t("delivery.fee.statusLabel")}</dt>
                  <dd>
                    {fee?.confirmationStatus === "CONFIRMED"
                      ? t("delivery.fee.statusConfirmed")
                      : t("delivery.fee.statusPending")}
                  </dd>
                </div>
              </dl>
            </section>
          ) : null}

          <section className="overflow-hidden rounded-xl border border-border bg-surface">
            <div className="border-b border-border px-4 py-3.5">
              <h2 className="flex items-center gap-2 text-[0.8125rem] font-semibold">
                <Package className="size-4 text-muted-foreground" aria-hidden="true" />
                {t("delivery.common.items")}
              </h2>
            </div>
            <ul className="divide-y divide-border px-4">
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
          </section>
        </div>
      </div>
    </>
  );
}

async function ShipmentSkeleton() {
  const { t } = await getServerI18n();
  return (
    <div role="status" aria-label={t("common.loading")}>
      <Skeleton className="h-3 w-24" />
      <Skeleton className="mt-4 h-8 w-64 max-w-full" />
      <div className="mt-5 grid gap-3 lg:grid-cols-[1.1fr_0.9fr]">
        <Skeleton className="h-80 w-full rounded-xl" />
        <Skeleton className="h-80 w-full rounded-xl" />
      </div>
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
