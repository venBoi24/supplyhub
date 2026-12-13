import type { Metadata } from "next";
import { ArrowLeft, ClipboardCheck, MapPin, Package, Phone, Truck } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { ActionForm } from "@/components/delivery/action-form";
import { ShipmentStatusBadge } from "@/components/delivery/shipment-status-badge";
import { ShipmentTimeline } from "@/components/delivery/shipment-timeline";
import { OrderStatusPill } from "@/components/vendor/order-status-pill";
import { StudioPageHead } from "@/components/vendor/studio-page-head";
import { Badge } from "@/components/ui/badge";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { decimalToCents, formatMoney } from "@/features/catalog/money";
import {
  ASSIGNMENT_STATUS_LABEL_KEYS,
  assignmentStatusTone,
  DELIVERY_METHOD_LABEL_KEYS,
  PROVIDER_TYPE_LABEL_KEYS,
} from "@/features/delivery/status";
import {
  cancelShipmentAction,
  generateOtpAction,
  offerAssignmentAction,
  transitionShipmentAction,
  verifyOtpAndCompleteAction,
  withdrawAssignmentAction,
} from "@/features/delivery/actions";
import { isWithinServiceArea } from "@/server/delivery/assignments";
import { canTransition, requiresProof } from "@/server/delivery/transitions";
import {
  getVendorShipment,
  listAssignableCompanies,
  listAssignableCouriers,
} from "@/server/delivery/queries";
import { requireApprovedVendor } from "@/server/auth/guards";
import { getServerI18n } from "@/i18n/server";
import type { ShipmentStatus } from "@/generated/prisma/enums";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.seller.detailTitle"),
    description: t("delivery.seller.intro"),
    robots: { index: false, follow: false },
  };
}

const SELLER_TRANSITIONS: readonly { to: ShipmentStatus; labelKey: string }[] = [
  { to: "READY_FOR_PICKUP", labelKey: "delivery.seller.actionReady" },
  { to: "PICKED_UP", labelKey: "delivery.seller.actionPickedUp" },
  { to: "IN_TRANSIT", labelKey: "delivery.seller.actionInTransit" },
  { to: "OUT_FOR_DELIVERY", labelKey: "delivery.seller.actionOutForDelivery" },
  { to: "DELIVERED", labelKey: "delivery.seller.actionDelivered" },
];

const CANCELLABLE: readonly ShipmentStatus[] = [
  "PENDING",
  "READY_FOR_PICKUP",
  "ASSIGNED",
  "ACCEPTED",
  "ARRIVED_AT_PICKUP",
];

export default function VendorShipmentPage(props: PageProps<"/vendor/deliveries/[shipmentId]">) {
  return (
    <Suspense fallback={<ShipmentSkeleton />}>
      <ShipmentContent params={props.params} />
    </Suspense>
  );
}

async function ShipmentContent({
  params,
}: {
  params: PageProps<"/vendor/deliveries/[shipmentId]">["params"];
}) {
  const [{ t, formatDate }, { vendorId }, { shipmentId }] = await Promise.all([
    getServerI18n(),
    requireApprovedVendor("/vendor/deliveries"),
    params,
  ]);
  const [shipment, couriers, companies] = await Promise.all([
    getVendorShipment(vendorId, shipmentId),
    listAssignableCouriers(vendorId),
    listAssignableCompanies(),
  ]);
  if (!shipment) notFound();

  const eligibleCouriers = couriers.filter((courier) =>
    isWithinServiceArea(
      { region: courier.region, district: courier.district },
      { region: shipment.dropoffRegion },
    ),
  );

  const isSellerDelivery =
    shipment.providerType === "SELLER" && shipment.deliveryMethod !== "STORE_PICKUP";
  const isStorePickup = shipment.deliveryMethod === "STORE_PICKUP";
  const context = { isSellerDelivery, isStorePickup };

  const transitions = SELLER_TRANSITIONS.filter((rule) =>
    canTransition(shipment.status, rule.to, "SELLER", context),
  );
  const needsProof = transitions.some((rule) => requiresProof(shipment.status, rule.to));
  const activeAssignment = shipment.assignments.find((assignment) => assignment.isActive) ?? null;
  const canOffer =
    !activeAssignment &&
    (["PENDING", "READY_FOR_PICKUP", "FAILED"] as ShipmentStatus[]).includes(shipment.status);
  const canCancel = CANCELLABLE.includes(shipment.status);
  const proof = shipment.proofs[0] ?? null;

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
        title={shipment.shipmentNumber}
        description={t("delivery.seller.lineSummary", {
          order: shipment.order.orderNumber,
          buyer: shipment.recipientName,
          date: formatDate(shipment.createdAt),
        })}
        action={
          <>
            <ShipmentStatusBadge status={shipment.status} t={t} />
            <Badge tone="neutral">{t(PROVIDER_TYPE_LABEL_KEYS[shipment.providerType])}</Badge>
            {shipment.trackingNumber ? (
              <Badge tone="neutral">{shipment.trackingNumber}</Badge>
            ) : null}
          </>
        }
      />

      <div className="grid items-start gap-3 lg:grid-cols-[1.1fr_0.9fr]">
        <div className="space-y-3">
          <section className="overflow-hidden rounded-xl border border-border bg-surface">
            <div className="border-b border-border px-4 py-3.5">
              <h2 className="text-[0.8125rem] font-semibold">{t("delivery.seller.infoTitle")}</h2>
            </div>
            <dl className="grid gap-x-6 gap-y-3 px-4 py-4 text-xs sm:grid-cols-2">
              <InfoRow label={t("delivery.seller.infoOrder")} value={shipment.order.orderNumber} />
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-muted-foreground">{t("delivery.seller.infoOrderStatus")}</dt>
                <dd>
                  <OrderStatusPill status={shipment.vendorOrder.status} />
                </dd>
              </div>
              <InfoRow
                label={t("delivery.seller.infoMethod")}
                value={t(DELIVERY_METHOD_LABEL_KEYS[shipment.deliveryMethod])}
              />
              <InfoRow
                label={t("delivery.seller.infoPackages")}
                value={t("delivery.common.packages", { count: shipment.packageCount })}
              />
              <InfoRow
                label={t("delivery.seller.infoCreated")}
                value={formatDate(shipment.createdAt)}
              />
              <InfoRow
                label={t("delivery.seller.infoUpdated")}
                value={formatDate(shipment.updatedAt)}
              />
              {shipment.pricingRuleKey ? (
                <InfoRow
                  label={t("delivery.seller.infoPricingRule")}
                  value={shipment.pricingRuleKey}
                />
              ) : null}
              {shipment.trackingNumber ? (
                <InfoRow
                  label={t("delivery.seller.infoTracking")}
                  value={shipment.trackingNumber}
                />
              ) : null}
            </dl>
          </section>

          {shipment.failureReason ? (
            <section className="overflow-hidden rounded-xl border border-danger/40 bg-surface">
              <div className="border-b border-danger/30 px-4 py-3.5">
                <h2 className="text-[0.8125rem] font-semibold text-danger">
                  {t("delivery.common.failure")}
                </h2>
              </div>
              <div className="space-y-1.5 px-4 py-4 text-xs leading-5">
                <p className="font-medium">{t(`delivery.reasons.${shipment.failureReason}`)}</p>
                {shipment.failureNote ? (
                  <p className="text-muted-foreground">{shipment.failureNote}</p>
                ) : null}
                {shipment.failureCount > 0 ? (
                  <p className="text-muted-foreground">
                    {t("delivery.seller.failureAttempts", { count: shipment.failureCount })}
                  </p>
                ) : null}
                <p className="pt-1 text-muted-foreground">{t("delivery.seller.failedRetryNote")}</p>
              </div>
            </section>
          ) : null}

          <section className="overflow-hidden rounded-xl border border-border bg-surface">
            <div className="border-b border-border px-4 py-3.5">
              <h2 className="text-[0.8125rem] font-semibold">{t("delivery.common.actions")}</h2>
            </div>
            <div className="space-y-4 px-4 py-4">
              {transitions.length === 0 ? (
                <p className="text-xs text-muted-foreground">{t("delivery.common.noActions")}</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {transitions
                    .filter((rule) => !requiresProof(shipment.status, rule.to))
                    .map((rule) => (
                      <ActionForm
                        key={rule.to}
                        action={transitionShipmentAction}
                        submitLabel={t(rule.labelKey)}
                        pendingLabel={t("delivery.common.saving")}
                        variant="secondary"
                        hideMessage
                      >
                        <input type="hidden" name="shipmentId" value={shipment.id} />
                        <input type="hidden" name="to" value={rule.to} />
                      </ActionForm>
                    ))}
                </div>
              )}

              {needsProof ? (
                <div className="rounded-lg border border-border bg-surface-muted/40 p-4">
                  <p className="flex items-center gap-2 text-xs font-medium">
                    <ClipboardCheck className="size-4 text-muted-foreground" aria-hidden="true" />
                    {t("delivery.common.deliveryCode")}
                  </p>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">
                    {t("delivery.seller.proofHint")}
                  </p>
                  <div className="mt-3 flex flex-wrap items-start gap-3">
                    <ActionForm
                      action={generateOtpAction}
                      submitLabel={t("delivery.common.sendCode")}
                      pendingLabel={t("delivery.common.sending")}
                      variant="secondary"
                      hideMessage
                    >
                      <input type="hidden" name="shipmentId" value={shipment.id} />
                    </ActionForm>
                    {proof && !proof.otpVerifiedAt ? (
                      <ActionForm
                        action={verifyOtpAndCompleteAction}
                        submitLabel={t("delivery.common.confirmDelivery")}
                        pendingLabel={t("delivery.common.saving")}
                        className="flex-1"
                      >
                        <input type="hidden" name="shipmentId" value={shipment.id} />
                        <input type="hidden" name="proofId" value={proof.id} />
                        <Field label={t("delivery.common.code")} htmlFor="seller-otp">
                          <Input
                            id="seller-otp"
                            name="code"
                            inputMode="numeric"
                            pattern="\d{6}"
                            maxLength={6}
                            required
                            autoComplete="one-time-code"
                          />
                        </Field>
                        <Field label={t("delivery.fee.actualLabel")} htmlFor="seller-actual-fee">
                          <Input
                            id="seller-actual-fee"
                            name="actualFee"
                            inputMode="decimal"
                            pattern="\d{1,10}(\.\d{1,2})?"
                            required
                          />
                        </Field>
                        <Field label={t("delivery.fee.methodLabel")} htmlFor="seller-fee-method">
                          <Select id="seller-fee-method" name="collectionMethod" required>
                            {(["CASH", "MOBILE_MONEY", "OTHER"] as const).map((method) => (
                              <option key={method} value={method}>
                                {t(`delivery.fee.methods.${method}`)}
                              </option>
                            ))}
                          </Select>
                        </Field>
                        <p className="text-xs leading-5 text-muted-foreground">
                          {t("delivery.fee.payDirectNote")}
                        </p>
                      </ActionForm>
                    ) : null}
                  </div>
                </div>
              ) : null}

              {canCancel ? (
                <ActionForm
                  action={cancelShipmentAction}
                  submitLabel={t("delivery.common.cancel")}
                  pendingLabel={t("delivery.common.saving")}
                  variant="secondary"
                >
                  <input type="hidden" name="shipmentId" value={shipment.id} />
                  <Field label={t("delivery.common.reason")} htmlFor="seller-cancel-reason">
                    <Input
                      id="seller-cancel-reason"
                      name="reason"
                      required
                      minLength={3}
                      maxLength={500}
                    />
                  </Field>
                  <ConfirmCheckbox label={t("delivery.seller.confirmCancel")} />
                </ActionForm>
              ) : null}
            </div>
          </section>

          <section className="overflow-hidden rounded-xl border border-border bg-surface">
            <div className="border-b border-border px-4 py-3.5">
              <h2 className="text-[0.8125rem] font-semibold">{t("delivery.common.courier")}</h2>
            </div>
            <div className="px-4 py-4">
              {activeAssignment ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-medium">
                      {activeAssignment.courier?.legalName ??
                        activeAssignment.company?.name ??
                        t("delivery.seller.unassigned")}
                    </span>
                    <Badge tone={assignmentStatusTone(activeAssignment.status)}>
                      {t(ASSIGNMENT_STATUS_LABEL_KEYS[activeAssignment.status])}
                    </Badge>
                    {activeAssignment.courier?.vendorId ? (
                      <Badge tone="neutral">{t("delivery.seller.managed")}</Badge>
                    ) : null}
                  </div>
                  {activeAssignment.courier?.phone || activeAssignment.company?.phone ? (
                    <p className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Phone className="size-3.5" aria-hidden="true" />
                      {activeAssignment.courier?.phone ?? activeAssignment.company?.phone}
                    </p>
                  ) : null}
                  <p className="text-xs text-muted-foreground">
                    {t("delivery.seller.assignmentOfferedAt", {
                      date: formatDate(activeAssignment.createdAt),
                    })}
                  </p>
                  <p className="text-[0.6875rem] leading-5 text-muted-foreground">
                    {t("delivery.seller.reassignHint")}
                  </p>
                  <ActionForm
                    action={withdrawAssignmentAction}
                    submitLabel={t("delivery.seller.withdraw")}
                    pendingLabel={t("delivery.common.saving")}
                    variant="secondary"
                  >
                    <input type="hidden" name="shipmentId" value={shipment.id} />
                    <ConfirmCheckbox label={t("delivery.seller.confirmWithdraw")} />
                  </ActionForm>
                </div>
              ) : canOffer ? (
                <div className="space-y-4">
                  {eligibleCouriers.length > 0 ? (
                    <ActionForm
                      action={offerAssignmentAction}
                      submitLabel={t("delivery.common.assign")}
                      pendingLabel={t("delivery.common.saving")}
                    >
                      <input type="hidden" name="shipmentId" value={shipment.id} />
                      <Field label={t("delivery.seller.chooseCourier")} htmlFor="assign-courier">
                        <Select id="assign-courier" name="courierId" required>
                          <option value="">{t("delivery.seller.chooseCourierPlaceholder")}</option>
                          {eligibleCouriers.map((courier) => (
                            <option key={courier.id} value={courier.id}>
                              {courier.legalName} · {courier.region}
                              {courier.vendorId ? ` · ${t("delivery.seller.managed")}` : ""}
                            </option>
                          ))}
                        </Select>
                      </Field>
                    </ActionForm>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      {t("delivery.seller.noEligibleCouriers")}
                    </p>
                  )}

                  {companies.length > 0 ? (
                    <div className="border-t border-border pt-4">
                      <ActionForm
                        action={offerAssignmentAction}
                        submitLabel={t("delivery.seller.assignCompany")}
                        pendingLabel={t("delivery.common.saving")}
                        variant="secondary"
                      >
                        <input type="hidden" name="shipmentId" value={shipment.id} />
                        <Field label={t("delivery.seller.chooseCompany")} htmlFor="assign-company">
                          <Select id="assign-company" name="companyId" required>
                            <option value="">
                              {t("delivery.seller.chooseCompanyPlaceholder")}
                            </option>
                            {companies.map((company) => (
                              <option key={company.id} value={company.id}>
                                {company.name} · {company.city}, {company.region}
                              </option>
                            ))}
                          </Select>
                        </Field>
                      </ActionForm>
                    </div>
                  ) : null}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">{t("delivery.seller.unassigned")}</p>
              )}
            </div>
          </section>

          <section className="overflow-hidden rounded-xl border border-border bg-surface">
            <div className="border-b border-border px-4 py-3.5">
              <h2 className="text-[0.8125rem] font-semibold">
                {t("delivery.seller.assignmentHistoryTitle")}
              </h2>
            </div>
            {shipment.assignments.length === 0 ? (
              <p className="px-4 py-4 text-xs text-muted-foreground">
                {t("delivery.seller.assignmentHistoryEmpty")}
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {shipment.assignments.map((assignment) => (
                  <li key={assignment.id} className="px-4 py-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-medium">
                          {assignment.courier?.legalName ??
                            assignment.company?.name ??
                            t("delivery.seller.unassigned")}
                        </p>
                        <p className="mt-0.5 text-[0.6875rem] text-muted-foreground">
                          {t("delivery.seller.assignmentOfferedAt", {
                            date: formatDate(assignment.createdAt),
                          })}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {assignment.isActive ? (
                          <Badge tone="accent">{t("delivery.seller.assignmentActive")}</Badge>
                        ) : null}
                        <Badge tone={assignmentStatusTone(assignment.status)}>
                          {t(ASSIGNMENT_STATUS_LABEL_KEYS[assignment.status])}
                        </Badge>
                      </div>
                    </div>
                    {assignment.acceptedAt ? (
                      <p className="mt-1 text-[0.6875rem] text-muted-foreground">
                        {t("delivery.seller.assignmentAcceptedAt", {
                          date: formatDate(assignment.acceptedAt),
                        })}
                      </p>
                    ) : null}
                    {assignment.declinedAt ? (
                      <p className="mt-1 text-[0.6875rem] text-muted-foreground">
                        {t("delivery.seller.assignmentDeclinedAt", {
                          date: formatDate(assignment.declinedAt),
                        })}
                      </p>
                    ) : null}
                    {assignment.expiresAt ? (
                      <p className="mt-1 text-[0.6875rem] text-muted-foreground">
                        {t("delivery.seller.assignmentExpiresAt", {
                          date: formatDate(assignment.expiresAt),
                        })}
                      </p>
                    ) : null}
                    {assignment.declineReason ? (
                      <p className="mt-1 text-[0.6875rem] text-muted-foreground">
                        {t("delivery.seller.assignmentDeclinedReason", {
                          reason: assignment.declineReason,
                        })}
                      </p>
                    ) : null}
                    {assignment.note ? (
                      <p className="mt-1 text-[0.6875rem] text-muted-foreground">
                        {assignment.note}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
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
                {shipment.dropoffCity}, {shipment.dropoffRegion}
              </p>
              {shipment.recipientPhone ? (
                <p className="text-muted-foreground">{shipment.recipientPhone}</p>
              ) : null}
              {shipment.deliveryInstructions ? (
                <p className="pt-2 text-muted-foreground">{shipment.deliveryInstructions}</p>
              ) : null}
            </address>
          </section>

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
            <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground">
              {t("delivery.common.deliveryFee")}:{" "}
              <span className="font-medium text-foreground tabular-nums">
                {formatMoney(decimalToCents(shipment.deliveryFee), shipment.currency)}
              </span>
            </p>
          </section>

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
              {shipment.pickupCity ? <p>{shipment.pickupCity}</p> : null}
            </address>
          </section>
        </div>
      </div>
    </>
  );
}

function ConfirmCheckbox({ label }: { label: string }) {
  return (
    <label className="flex items-start gap-2 text-xs leading-5 text-muted-foreground">
      <input type="checkbox" required className="mt-0.5 size-4 shrink-0 rounded border-border" />
      <span>{label}</span>
    </label>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium break-words">{value}</dd>
    </div>
  );
}

async function ShipmentSkeleton() {
  const { t } = await getServerI18n();
  return (
    <div role="status" aria-label={t("common.loading")}>
      <Skeleton className="h-3 w-28" />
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
