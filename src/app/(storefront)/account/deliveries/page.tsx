import type { Metadata } from "next";
import { ArrowLeft, ArrowRight, Truck } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { PageShell } from "@/components/storefront/page-shell";
import { RefreshTrackingButton } from "@/components/delivery/refresh-tracking-button";
import { ShipmentStatusBadge } from "@/components/delivery/shipment-status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { decimalToCents, formatMoney } from "@/features/catalog/money";
import { PROVIDER_TYPE_LABEL_KEYS } from "@/features/delivery/status";
import { listBuyerShipments } from "@/server/delivery/queries";
import { requireActor } from "@/server/auth/guards";
import { getServerI18n, type ServerI18n } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.buyer.title"),
    description: t("delivery.buyer.intro"),
    robots: { index: false, follow: false },
  };
}

export default function BuyerDeliveriesPage() {
  return (
    <Suspense fallback={<DeliveriesSkeleton />}>
      <DeliveriesContent />
    </Suspense>
  );
}

async function DeliveriesContent() {
  const [{ t, formatDate }, actor] = await Promise.all([
    getServerI18n(),
    requireActor("/account/deliveries"),
  ]);
  const shipments = await listBuyerShipments(actor.id);

  return (
    <PageShell className="pt-10 sm:pt-14">
      <Link
        href="/account"
        className="inline-flex items-center gap-1.5 rounded-sm text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        {t("account.account")}
      </Link>

      <div className="mt-6 flex flex-wrap items-end justify-between gap-4 border-b border-border pb-8">
        <div>
          <p className="eyebrow text-muted-foreground">{t("delivery.buyer.eyebrow")}</p>
          <h1 className="mt-3 font-display text-4xl leading-none font-medium tracking-[-0.04em] sm:text-5xl">
            {t("delivery.buyer.title")}
          </h1>
          <p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground">
            {t("delivery.buyer.intro")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <RefreshTrackingButton />
          <Button asChild variant="secondary" size="sm">
            <Link href="/account/orders">{t("delivery.buyer.viewOrders")}</Link>
          </Button>
        </div>
      </div>

      <div className="mt-8">
        {shipments.length === 0 ? (
          <EmptyState
            icon={<Truck className="size-5" aria-hidden="true" />}
            title={t("delivery.buyer.emptyTitle")}
            description={t("delivery.buyer.emptyBody")}
          >
            <Button asChild>
              <Link href="/products">{t("common.browseCatalog")}</Link>
            </Button>
          </EmptyState>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
            {shipments.map((shipment) => (
              <li key={shipment.id}>
                <ShipmentRow shipment={shipment} i18n={{ t, formatDate }} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </PageShell>
  );
}

type BuyerShipmentRow = Awaited<ReturnType<typeof listBuyerShipments>>[number];

function ShipmentRow({
  shipment,
  i18n,
}: {
  shipment: BuyerShipmentRow;
  i18n: Pick<ServerI18n, "t" | "formatDate">;
}) {
  const { t, formatDate } = i18n;
  const courier = shipment.assignments[0]?.courier;

  return (
    <Link
      href={`/account/deliveries/${shipment.id}`}
      className="flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-5 transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none sm:px-6"
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-medium tabular-nums">{shipment.shipmentNumber}</p>
          <ShipmentStatusBadge status={shipment.status} t={t} />
          <Badge tone="neutral">{t(PROVIDER_TYPE_LABEL_KEYS[shipment.providerType])}</Badge>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          {t("delivery.buyer.lineSummary", {
            vendor: shipment.vendor.name,
            order: shipment.order.orderNumber,
            date: formatDate(shipment.updatedAt),
          })}
        </p>
        <p className="mt-1 truncate text-xs text-muted-foreground">
          {shipment.status === "DELIVERED" && shipment.deliveredAt
            ? t("delivery.buyer.deliveredNotice", {
                date: formatDate(shipment.deliveredAt),
              })
            : courier
              ? t("delivery.buyer.courierLine", { name: courier.legalName })
              : t("delivery.buyer.noCourier")}
        </p>
      </div>
      <div className="flex items-center gap-4">
        <p className="text-sm font-medium tabular-nums">
          {formatMoney(decimalToCents(shipment.deliveryFee), shipment.currency)}
        </p>
        <ArrowRight className="size-4 text-muted-foreground" aria-hidden="true" />
      </div>
    </Link>
  );
}

async function DeliveriesSkeleton() {
  const { t } = await getServerI18n();
  return (
    <PageShell className="pt-10 sm:pt-14">
      <div role="status" aria-label={t("common.loading")}>
        <div className="border-b border-border pb-8">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="mt-4 h-12 w-72 max-w-full" />
          <Skeleton className="mt-4 h-4 w-full max-w-lg" />
        </div>
        <div className="mt-8 space-y-px">
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="mt-3 h-24 w-full rounded-xl" />
          <Skeleton className="mt-3 h-24 w-full rounded-xl" />
        </div>
      </div>
      <span className="sr-only">{t("common.loading")}</span>
    </PageShell>
  );
}

export const instant = false;
