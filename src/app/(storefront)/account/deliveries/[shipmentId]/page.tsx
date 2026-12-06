import type { Metadata } from "next";
import { ArrowLeft, MapPin, Package, Phone, Truck } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { ActionForm } from "@/components/delivery/action-form";
import { RefreshTrackingButton } from "@/components/delivery/refresh-tracking-button";
import { ShipmentStatusBadge } from "@/components/delivery/shipment-status-badge";
import { ShipmentTimeline } from "@/components/delivery/shipment-timeline";
import { PageShell } from "@/components/storefront/page-shell";
import { Badge } from "@/components/ui/badge";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import { cancelShipmentAction } from "@/features/delivery/actions";
import { decimalToCents, formatMoney } from "@/features/catalog/money";
import { PROVIDER_TYPE_LABEL_KEYS } from "@/features/delivery/status";
import { getBuyerShipment } from "@/server/delivery/queries";
import { requireActor } from "@/server/auth/guards";
import { getServerI18n } from "@/i18n/server";
import type { ShipmentStatus } from "@/generated/prisma/enums";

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
  const [{ t, formatDate }, actor, { shipmentId }] = await Promise.all([
    getServerI18n(),
    requireActor("/account/deliveries"),
    params,
  ]);
  const shipment = await getBuyerShipment(actor.id, shipmentId);
  if (!shipment) notFound();

  const courier = shipment.assignments[0]?.courier;
  const company = shipment.assignments[0]?.company;
  const canCancel = CANCELLABLE.includes(shipment.status);

  return (
    <PageShell className="pt-10 sm:pt-14">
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

      <div className="mt-6 space-y-3">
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
      </div>

      <div className="mt-8 grid items-start gap-6 lg:grid-cols-[1.15fr_0.85fr] lg:gap-10">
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
          <section
            aria-labelledby="courier-heading"
            className="rounded-xl border border-border bg-surface p-6 sm:p-8"
          >
            <div className="flex items-center gap-2">
              <Truck className="size-4 text-muted-foreground" aria-hidden="true" />
              <h2 id="courier-heading" className="eyebrow text-muted-foreground">
                {t("delivery.common.courier")}
              </h2>
            </div>
            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-muted-foreground">{t("delivery.buyer.providerLabel")}</dt>
                <dd className="text-right font-medium">
                  {t(PROVIDER_TYPE_LABEL_KEYS[shipment.providerType])}
                </dd>
              </div>
              {courier || company ? (
                <div className="flex items-baseline justify-between gap-4">
                  <dt className="text-muted-foreground">{t("delivery.common.courier")}</dt>
                  <dd className="space-y-1 text-right">
                    <p className="font-medium">{courier?.legalName ?? company?.name}</p>
                    {courier?.phone ? (
                      <p className="flex items-center justify-end gap-1.5 text-muted-foreground">
                        <Phone className="size-3.5" aria-hidden="true" />
                        {courier.phone}
                      </p>
                    ) : null}
                  </dd>
                </div>
              ) : (
                <p className="text-muted-foreground">{t("delivery.buyer.noCourier")}</p>
              )}
            </dl>
          </section>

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
    </PageShell>
  );
}

async function ShipmentSkeleton() {
  const { t } = await getServerI18n();
  return (
    <PageShell className="pt-10 sm:pt-14">
      <div role="status" aria-label={t("common.loading")}>
        <Skeleton className="h-3 w-24" />
        <Skeleton className="mt-4 h-10 w-80 max-w-full" />
        <div className="mt-8 grid gap-6 lg:grid-cols-[1.15fr_0.85fr]">
          <Skeleton className="h-72 w-full rounded-xl" />
          <Skeleton className="h-72 w-full rounded-xl" />
        </div>
      </div>
      <span className="sr-only">{t("common.loading")}</span>
    </PageShell>
  );
}

export const instant = false;
