import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, MapPin, Phone, Truck } from "lucide-react";
import { Suspense } from "react";

import { ShipmentStatusBadge } from "@/components/delivery/shipment-status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { OrderStatusForm } from "@/components/vendor/order-status-form";
import { OrderStatusPill } from "@/components/vendor/order-status-pill";
import { StudioPageHead } from "@/components/vendor/studio-page-head";
import { decimalToCents, formatMoney } from "@/features/catalog/money";
import { getVendorOrderDetail } from "@/features/checkout/vendor-operations";
import { requireApprovedVendor } from "@/server/auth/guards";
import { getServerI18n } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("studio.orderDetailTitle"),
    robots: { index: false, follow: false },
  };
}

export default function VendorOrderDetailPage({ params }: PageProps<"/vendor/orders/[id]">) {
  return (
    <Suspense fallback={<DetailSkeleton />}>
      <DetailContent params={params} />
    </Suspense>
  );
}

/**
 * Read-only view of one vendor slice of an order. Nothing here can change the buyer's order:
 * the only mutation offered is the seller's own fulfilment status, which is the same action
 * the list page already exposes and is authorized against `vendorOrderId` on the server.
 */
async function DetailContent({ params }: { params: PageProps<"/vendor/orders/[id]">["params"] }) {
  const [{ t, formatDate }, { vendorId }] = await Promise.all([
    getServerI18n(),
    requireApprovedVendor("/vendor/orders"),
  ]);
  const routeParams = await params;
  const order = await getVendorOrderDetail(vendorId, routeParams.id);

  if (!order) notFound();

  const dropoff = [
    order.order.addressLine1,
    order.order.addressLine2,
    order.order.city,
    order.order.region,
    order.order.postalCode,
    order.order.countryCode,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <>
      <Link
        href="/vendor/orders"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        {t("studio.backToOrders")}
      </Link>

      <StudioPageHead
        title={t("studio.orderDetailHeading", { number: order.order.orderNumber })}
        description={t("studio.placedOn", { date: formatDate(order.order.placedAt) })}
        action={<OrderStatusPill status={order.status} />}
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-5">
          <section className="overflow-hidden rounded-xl border border-border bg-surface">
            <h2 className="border-b border-border px-5 py-4 font-display text-base font-medium tracking-[-0.01em]">
              {t("studio.itemsHeading")}
            </h2>
            <ul>
              {order.items.map((item) => (
                <li
                  key={item.id}
                  className="flex items-start justify-between gap-4 border-b border-border px-5 py-4 last:border-b-0"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{item.productName}</p>
                    <p className="mt-1 font-mono text-[0.6875rem] text-muted-foreground">
                      {item.sku} · {t("studio.quantityLine", { count: String(item.quantity) })}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-mono text-sm font-medium tabular-nums">
                      {formatMoney(decimalToCents(item.lineTotal), item.currency)}
                    </p>
                    <p className="mt-1 font-mono text-[0.6875rem] text-muted-foreground tabular-nums">
                      {formatMoney(decimalToCents(item.unitPrice), item.currency)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
            <div className="flex items-center justify-between gap-4 border-t border-border bg-surface-muted px-5 py-4">
              <p className="text-sm font-medium">{t("studio.vendorSubtotal")}</p>
              <p className="font-mono text-sm font-semibold tabular-nums">
                {formatMoney(decimalToCents(order.subtotal), order.currency)}
              </p>
            </div>
          </section>

          <section className="rounded-xl border border-border bg-surface p-5">
            <h2 className="font-display text-base font-medium tracking-[-0.01em]">
              {t("studio.deliveryHeading")}
            </h2>
            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex items-start gap-2.5">
                <MapPin
                  className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <dt className="eyebrow text-muted-foreground">{t("studio.dropoffAddress")}</dt>
                  <dd className="mt-1 leading-6">{dropoff || "—"}</dd>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <Phone
                  className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <dt className="eyebrow text-muted-foreground">{t("studio.recipient")}</dt>
                  <dd className="mt-1 leading-6">
                    {order.order.recipientName}
                    {order.order.contactPhone ? (
                      <>
                        {" · "}
                        <span dir="ltr">{order.order.contactPhone}</span>
                      </>
                    ) : null}
                  </dd>
                </div>
              </div>
            </dl>
          </section>
        </div>

        <div className="space-y-5">
          <section className="rounded-xl border border-border bg-surface p-5">
            <h2 className="font-display text-base font-medium tracking-[-0.01em]">
              {t("studio.fulfilmentHeading")}
            </h2>
            <OrderStatusForm orderId={order.id} status={order.status} />
          </section>

          <section className="rounded-xl border border-border bg-surface p-5">
            <div className="flex items-center gap-2.5">
              <Truck className="size-4 text-muted-foreground" aria-hidden="true" />
              <h2 className="font-display text-base font-medium tracking-[-0.01em]">
                {t("studio.shipmentHeading")}
              </h2>
            </div>
            {order.shipment ? (
              <dl className="mt-4 space-y-3 text-sm">
                <div>
                  <dt className="eyebrow text-muted-foreground">{t("common.status")}</dt>
                  <dd className="mt-1.5">
                    <ShipmentStatusBadge status={order.shipment.status} t={t} />
                  </dd>
                </div>
                <div>
                  <dt className="eyebrow text-muted-foreground">{t("studio.shipmentNumber")}</dt>
                  <dd className="mt-1 font-mono text-xs" dir="ltr">
                    {order.shipment.shipmentNumber}
                  </dd>
                </div>
                {order.shipment.trackingNumber ? (
                  <div>
                    <dt className="eyebrow text-muted-foreground">{t("orders.trackingCode")}</dt>
                    <dd className="mt-1 font-mono text-xs" dir="ltr">
                      {order.shipment.trackingNumber}
                    </dd>
                  </div>
                ) : null}
                <div>
                  <dt className="eyebrow text-muted-foreground">
                    {t("studio.lastShipmentUpdate")}
                  </dt>
                  <dd className="mt-1">{formatDate(order.shipment.updatedAt)}</dd>
                </div>
                <div>
                  <dt className="eyebrow text-muted-foreground">{t("studio.deliveriesFee")}</dt>
                  <dd className="mt-1 font-mono tabular-nums">
                    {formatMoney(decimalToCents(order.shipment.deliveryFee), order.currency)}
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="mt-3 text-sm leading-6 text-muted-foreground">
                {t("studio.noShipmentYet")}
              </p>
            )}
          </section>

          <section className="rounded-xl border border-border bg-surface p-5 text-sm">
            <h2 className="font-display text-base font-medium tracking-[-0.01em]">
              {t("studio.orderMetaHeading")}
            </h2>
            <dl className="mt-4 space-y-3">
              <div>
                <dt className="eyebrow text-muted-foreground">{t("orders.orderNumber")}</dt>
                <dd className="mt-1 font-mono text-xs" dir="ltr">
                  {order.order.orderNumber}
                </dd>
              </div>
              <div>
                <dt className="eyebrow text-muted-foreground">{t("studio.placedLabel")}</dt>
                <dd className="mt-1">{formatDate(order.order.placedAt)}</dd>
              </div>
              <div>
                <dt className="eyebrow text-muted-foreground">{t("orders.paidAt")}</dt>
                <dd className="mt-1">
                  {order.order.paidAt ? formatDate(order.order.paidAt) : "—"}
                </dd>
              </div>
              <div>
                <dt className="eyebrow text-muted-foreground">{t("studio.updatedLabel")}</dt>
                <dd className="mt-1">{formatDate(order.updatedAt)}</dd>
              </div>
            </dl>
          </section>

          <p className="text-xs leading-5 text-muted-foreground">{t("studio.readOnlyNote")}</p>
        </div>
      </div>

      {order.items.length === 0 ? (
        <EmptyState
          title={t("studio.noOrdersTitle")}
          description={t("studio.noOrdersBody")}
          className="mt-6"
        />
      ) : null}
    </>
  );
}

async function DetailSkeleton() {
  const { t } = await getServerI18n();

  return (
    <div role="status" aria-label={t("common.loading")}>
      <Skeleton className="h-4 w-32" />
      <Skeleton className="mt-4 h-7 w-60 max-w-full" />
      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Skeleton className="h-72 w-full rounded-xl" />
        <Skeleton className="h-72 w-full rounded-xl" />
      </div>
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
