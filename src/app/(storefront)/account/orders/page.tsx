import type { Metadata } from "next";
import { ArrowRight, PackageSearch } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { AccountPageHead } from "@/components/account/account-page-head";
import { formatMoney } from "@/features/catalog/money";
import { listCustomerOrders } from "@/features/checkout/queries";
import { ORDER_STATUS_LABEL_KEYS, ORDER_STATUS_TONES } from "@/features/checkout/status";
import { requireActor } from "@/server/auth/guards";
import { getServerI18n, type ServerI18n } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("orders.listMetaTitle"),
    description: t("orders.listMetaDescription"),
    robots: { index: false, follow: false },
  };
}

export default function AccountOrdersPage() {
  return (
    <Suspense fallback={<OrdersSkeleton />}>
      <OrdersContent />
    </Suspense>
  );
}

async function OrdersContent() {
  const [{ t, formatDate }, actor] = await Promise.all([
    getServerI18n(),
    requireActor("/account/orders"),
  ]);
  const orders = await listCustomerOrders(actor.id);

  return (
    <div>
      <AccountPageHead
        title={t("orders.title")}
        description={t("orders.intro")}
        action={
          <>
            <Button asChild size="sm">
              <Link href="/account/deliveries">{t("orders.trackDelivery")}</Link>
            </Button>
            <Button asChild variant="secondary" size="sm">
              <Link href="/products">{t("orders.continueBrowsing")}</Link>
            </Button>
          </>
        }
      />

      <div>
        {orders.length === 0 ? (
          <EmptyState
            icon={<PackageSearch className="size-5" aria-hidden="true" />}
            title={t("orders.emptyTitle")}
            description={t("orders.emptyBody")}
          >
            <Button asChild>
              <Link href="/products">{t("common.browseCatalog")}</Link>
            </Button>
            <Button asChild variant="secondary">
              <Link href="/cart">{t("orders.reviewYourCart")}</Link>
            </Button>
          </EmptyState>
        ) : (
          <ul className="space-y-3">
            {orders.map((order) => (
              <li key={order.orderNumber}>
                <OrderRow order={order} i18n={{ t, formatDate }} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

type CustomerOrderRow = Awaited<ReturnType<typeof listCustomerOrders>>[number];

function OrderRow({
  order,
  i18n,
}: {
  order: CustomerOrderRow;
  i18n: Pick<ServerI18n, "t" | "formatDate">;
}) {
  const { t, formatDate } = i18n;

  return (
    <Link
      href={`/orders/${order.orderNumber}`}
      className="block rounded-xl border border-border bg-surface p-4 transition-colors hover:border-border-strong hover:bg-surface-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-mono text-sm font-medium">{order.orderNumber}</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {t("orders.lineSummary", {
              objects: t(
                order.itemCount === 1 ? "orders.objectCountOne" : "orders.objectCountMany",
                {
                  count: order.itemCount,
                },
              ),
              studios: t("common.studioCount", {
                count: order.vendorNames.length,
                studios: t(
                  order.vendorNames.length === 1 ? "common.studioOne" : "common.studioMany",
                ),
              }),
              date: formatDate(order.placedAt),
            })}
          </p>
          <p className="mt-1 truncate text-[0.6875rem] text-muted-foreground">
            {order.vendorNames.join(", ")}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Badge tone={ORDER_STATUS_TONES[order.status]}>
            {t(ORDER_STATUS_LABEL_KEYS[order.status])}
          </Badge>
          <p className="font-mono text-sm font-medium tabular-nums">
            {formatMoney(order.totalCents, order.currency)}
          </p>
          <ArrowRight className="size-4 text-muted-foreground" aria-hidden="true" />
        </div>
      </div>
    </Link>
  );
}

async function OrdersSkeleton() {
  const { t } = await getServerI18n();
  return (
    <div>
      <div role="status" aria-label={t("orders.loadingOrders")}>
        <div className="mb-5">
          <Skeleton className="h-7 w-40" />
          <Skeleton className="mt-2 h-3.5 w-80 max-w-full" />
        </div>
        <div className="space-y-3">
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
        </div>
      </div>
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
