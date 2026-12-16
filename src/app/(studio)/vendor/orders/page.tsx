import type { Metadata } from "next";
import { Ban, ClipboardList, LoaderCircle, PackageCheck, ShoppingBag, Truck } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { CourierTabStrip } from "@/components/delivery/courier-ui";
import { OrderStatusForm } from "@/components/vendor/order-status-form";
import { OrderStatusPill } from "@/components/vendor/order-status-pill";
import { StudioPageHead } from "@/components/vendor/studio-page-head";
import { decimalToCents, formatMoney } from "@/features/catalog/money";
import { ORDER_STATUS_LABEL_KEYS } from "@/features/checkout/status";
import { listVendorOrders } from "@/features/checkout/vendor-operations";
import { countVendorOrdersByStatus } from "@/features/vendors/overview-queries";
import { formatDate } from "@/lib/utils/format-date";
import { requireVendorStudioRead } from "@/server/auth/guards";
import { getServerI18n } from "@/i18n/server";
import type { OrderStatus } from "@/generated/prisma/enums";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("studio.ordersTitle"),
    robots: { index: false, follow: false },
  };
}

/** The queue a seller works through, in the order the work arrives. */
const ORDER_TABS = [
  { status: "UNPAID", icon: ShoppingBag },
  { status: "PROCESSING", icon: LoaderCircle },
  { status: "SHIPPED", icon: Truck },
  { status: "DELIVERED", icon: PackageCheck },
  { status: "CANCELLED", icon: Ban },
] as const satisfies readonly { status: OrderStatus; icon: typeof Truck }[];

export default function VendorOrdersPage(props: PageProps<"/vendor/orders">) {
  return (
    <Suspense fallback={<OrdersSkeleton />}>
      <VendorOrdersContent searchParams={props.searchParams} />
    </Suspense>
  );
}

async function VendorOrdersContent({
  searchParams,
}: {
  searchParams: PageProps<"/vendor/orders">["searchParams"];
}) {
  const [{ t }, { vendorId }, params] = await Promise.all([
    getServerI18n(),
    requireVendorStudioRead("/vendor/orders"),
    searchParams,
  ]);

  // Only the statuses a seller acts on are offered; an expired or legacy awaiting-payment basket is not
  // order work, and a query string naming anything else simply lands on the unfiltered list.
  const requested = Array.isArray(params.status) ? params.status[0] : params.status;
  const active = ORDER_TABS.find((tab) => tab.status === requested);
  // Legacy paid rows share the new-orders tab so historical orders stay reachable.
  const activeStatuses = active
    ? active.status === "UNPAID"
      ? (["UNPAID", "PAID"] as const)
      : [active.status]
    : undefined;
  const [orders, counts] = await Promise.all([
    listVendorOrders(vendorId, activeStatuses ? { statuses: activeStatuses } : {}),
    countVendorOrdersByStatus(vendorId),
  ]);

  return (
    <>
      <StudioPageHead
        title={t("studio.orders")}
        description={t("studio.ordersIntro")}
        action={
          <Button asChild variant="secondary" size="sm">
            <Link href="/api/vendor/orders/export">{t("studio.exportCsv")}</Link>
          </Button>
        }
      />

      <CourierTabStrip
        label={t("studio.ordersTabsAria")}
        active={active?.status ?? "all"}
        tabs={[
          {
            key: "all",
            href: "/vendor/orders",
            label: t("orders.allOrders"),
            count: counts.total,
            icon: ClipboardList,
          },
          ...ORDER_TABS.map((tab) => ({
            key: tab.status,
            href: `/vendor/orders?status=${tab.status}`,
            label: t(
              tab.status === "UNPAID"
                ? "studio.desk.newOrders"
                : ORDER_STATUS_LABEL_KEYS[tab.status],
            ),
            count:
              tab.status === "UNPAID"
                ? (counts.byStatus.UNPAID ?? 0) + (counts.byStatus.PAID ?? 0)
                : (counts.byStatus[tab.status] ?? 0),
            icon: tab.icon,
          })),
        ]}
      />

      {orders.length === 0 ? (
        <EmptyState
          icon={<PackageCheck className="size-5" aria-hidden="true" />}
          title={active ? t("studio.noOrdersFilteredTitle") : t("studio.noOrdersTitle")}
          description={active ? t("studio.noOrdersFilteredBody") : t("studio.noOrdersBody")}
        >
          {active ? (
            <Button asChild variant="secondary">
              <Link href="/vendor/orders">{t("studio.receipts.clearFilters")}</Link>
            </Button>
          ) : null}
        </EmptyState>
      ) : (
        <ul className="space-y-3">
          {orders.map((order) => (
            <li key={order.id} className="rounded-xl border border-border bg-surface p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-mono text-sm font-medium">
                    <Link
                      href={`/vendor/orders/${order.id}`}
                      className="underline-offset-4 hover:underline"
                    >
                      {order.order.orderNumber}
                    </Link>
                  </h2>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {t("studio.orderFor", {
                      name: order.order.recipientName,
                      date: formatDate(order.createdAt),
                    })}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <OrderStatusPill status={order.status} />
                  <p className="font-mono text-sm font-medium tabular-nums">
                    {formatMoney(decimalToCents(order.subtotal), order.currency)}
                  </p>
                </div>
              </div>
              <ul className="mt-4 space-y-2 border-t border-border pt-4 text-sm">
                {order.items.map((item, index) => (
                  <li key={`${order.id}-${index}`} className="flex flex-wrap justify-between gap-2">
                    <span>
                      {item.productName}{" "}
                      <span className="text-muted-foreground">× {item.quantity}</span>
                    </span>
                    <span className="font-mono text-xs text-muted-foreground">{item.sku}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                <OrderStatusForm orderId={order.id} status={order.status} />
                <Link
                  href={`/vendor/orders/${order.id}`}
                  className="text-xs font-medium text-accent underline-offset-4 hover:underline"
                >
                  {t("studio.viewOrder")}
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

async function OrdersSkeleton() {
  const { t } = await getServerI18n();

  return (
    <div role="status" aria-label={t("studio.loadingOrders")}>
      <div className="mb-5">
        <Skeleton className="h-7 w-28" />
        <Skeleton className="mt-2 h-3.5 w-80 max-w-full" />
      </div>
      <div className="space-y-3">
        {Array.from({ length: 3 }, (_, index) => (
          <Skeleton key={index} className="h-48 w-full rounded-xl" />
        ))}
      </div>
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
