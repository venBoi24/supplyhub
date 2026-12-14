import type { Metadata } from "next";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  History,
  Inbox,
  Package,
  Route,
  Truck,
} from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import type { ReactNode } from "react";

import { CourierDeliveryCard } from "@/components/delivery/courier-delivery-card";
import { MatchingHeartbeat } from "@/components/delivery/matching-heartbeat";
import {
  CourierEmptyState,
  CourierPageHeader,
  CourierPanel,
  CourierPanelHeading,
  CourierTabStrip,
} from "@/components/delivery/courier-ui";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  groupCourierShipments,
  normalizeCourierDeliveryTab,
  type CourierDeliveryTab,
} from "@/features/delivery/courier-queue";
import { getServerI18n } from "@/i18n/server";
import type { ServerI18n } from "@/i18n/server";
import { requireApprovedCourier } from "@/server/auth/guards";
import { listCourierOffers, listCourierShipments } from "@/server/delivery/queries";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.courierApp.deliveries.title"),
    description: t("delivery.courierApp.deliveries.description"),
    robots: { index: false, follow: false },
  };
}

export default function CourierDeliveriesPage({ searchParams }: PageProps<"/courier/deliveries">) {
  return (
    <Suspense fallback={<DeliveriesSkeleton />}>
      <DeliveriesContent searchParams={searchParams} />
    </Suspense>
  );
}

async function DeliveriesContent({
  searchParams,
}: {
  searchParams: PageProps<"/courier/deliveries">["searchParams"];
}) {
  const [i18n, { courierId }, params] = await Promise.all([
    getServerI18n(),
    requireApprovedCourier("/courier/deliveries"),
    searchParams,
  ]);
  const { t, formatDate } = i18n;
  const tab = normalizeCourierDeliveryTab(params.tab);

  const [shipments, offers] = await Promise.all([
    listCourierShipments(courierId),
    listCourierOffers(courierId),
  ]);

  const groups = groupCourierShipments(shipments);
  const pendingOffers = offers.filter((offer) => !offer.expiresAt || offer.expiresAt > new Date());

  const tabs: Array<{
    key: CourierDeliveryTab;
    label: string;
    count: number;
    icon: typeof Package;
  }> = [
    {
      key: "active",
      label: t("delivery.courierApp.deliveries.tabs.active"),
      count: groups.queue.length,
      icon: Route,
    },
    {
      key: "pickup",
      label: t("delivery.courierApp.deliveries.tabs.pickup"),
      count: groups.awaitingPickup.length,
      icon: Truck,
    },
    {
      key: "progress",
      label: t("delivery.courierApp.deliveries.tabs.progress"),
      count: groups.inProgress.length,
      icon: Package,
    },
    {
      key: "completed",
      label: t("delivery.courierApp.deliveries.tabs.completed"),
      count: groups.completed.length,
      icon: CheckCircle2,
    },
    {
      key: "issues",
      label: t("delivery.courierApp.deliveries.tabs.issues"),
      count: groups.issues.length,
      icon: AlertTriangle,
    },
    {
      key: "history",
      label: t("delivery.courierApp.deliveries.tabs.history"),
      count: groups.history.length,
      icon: History,
    },
  ];

  return (
    <>
      <MatchingHeartbeat />

      <CourierPageHeader
        eyebrow={t("delivery.courierApp.deliveries.eyebrow")}
        title={t("delivery.courierApp.deliveries.title")}
        description={t("delivery.courierApp.deliveries.description")}
        action={
          pendingOffers.length ? (
            <Button asChild variant="secondary" size="md">
              <Link href="/courier/offers">
                <Inbox className="size-4" aria-hidden="true" />
                {t("delivery.courierApp.deliveries.offersWaiting", { count: pendingOffers.length })}
              </Link>
            </Button>
          ) : null
        }
      />

      <CourierTabStrip
        label={t("delivery.courierApp.deliveries.tabsAria")}
        active={tab}
        tabs={tabs.map((entry) => ({
          key: entry.key,
          href:
            entry.key === "active" ? "/courier/deliveries" : `/courier/deliveries?tab=${entry.key}`,
          label: entry.label,
          count: entry.count,
          icon: entry.icon,
        }))}
      />

      {tab === "active" ? (
        <DeliverySection
          icon={Route}
          title={t("delivery.courierApp.deliveries.activeTitle")}
          meta={groups.queue.length}
          body={
            groups.queue.length ? (
              <p className="border-b border-border/50 px-4 py-2.5 text-xs text-muted-foreground sm:px-5">
                {t("delivery.courierApp.deliveries.queueHint")}
              </p>
            ) : null
          }
          empty={
            <CourierEmptyState
              icon={Route}
              title={t("delivery.courierApp.deliveries.activeTitle")}
              body={t("delivery.courierApp.deliveries.noActive")}
              action={
                <Button asChild variant="secondary" size="md">
                  <Link href="/courier/offers">
                    {t("delivery.nav.offers")}
                    <ArrowRight className="size-3.5" aria-hidden="true" />
                  </Link>
                </Button>
              }
            />
          }
          shipments={groups.queue}
          dateFor={() => null}
          i18n={i18n}
        />
      ) : null}

      {tab === "pickup" ? (
        <DeliverySection
          icon={Truck}
          title={t("delivery.courierApp.deliveries.awaitingPickup")}
          meta={groups.awaitingPickup.length}
          empty={
            <CourierEmptyState
              icon={Truck}
              title={t("delivery.courierApp.deliveries.awaitingPickup")}
              body={t("delivery.courierApp.deliveries.noPickup")}
            />
          }
          shipments={groups.awaitingPickup}
          dateFor={() => null}
          i18n={i18n}
        />
      ) : null}

      {tab === "progress" ? (
        <DeliverySection
          icon={Package}
          title={t("delivery.courierApp.deliveries.inProgress")}
          meta={groups.inProgress.length}
          empty={
            <CourierEmptyState
              icon={Package}
              title={t("delivery.courierApp.deliveries.inProgress")}
              body={t("delivery.courierApp.deliveries.noProgress")}
            />
          }
          shipments={groups.inProgress}
          dateFor={() => null}
          i18n={i18n}
        />
      ) : null}

      {tab === "completed" ? (
        <DeliverySection
          icon={CheckCircle2}
          title={t("delivery.courierApp.deliveries.completedTitle")}
          meta={groups.completed.length}
          empty={
            <CourierEmptyState
              icon={CheckCircle2}
              title={t("delivery.courierApp.deliveries.completedTitle")}
              body={t("delivery.courierApp.deliveries.noCompleted")}
            />
          }
          shipments={groups.completed}
          dateFor={(shipment) => (shipment.deliveredAt ? formatDate(shipment.deliveredAt) : null)}
          i18n={i18n}
        />
      ) : null}

      {tab === "issues" ? (
        <DeliverySection
          icon={AlertTriangle}
          title={t("delivery.courierApp.deliveries.issuesTitle")}
          meta={groups.issues.length}
          empty={
            <CourierEmptyState
              icon={AlertTriangle}
              title={t("delivery.courierApp.deliveries.issuesTitle")}
              body={t("delivery.courierApp.deliveries.noIssues")}
            />
          }
          shipments={groups.issues}
          dateFor={(shipment) => {
            const date = shipment.failedAt ?? shipment.returnedAt ?? shipment.cancelledAt;
            return date ? formatDate(date) : null;
          }}
          i18n={i18n}
        />
      ) : null}

      {tab === "history" ? (
        <DeliverySection
          icon={History}
          title={t("delivery.courierApp.deliveries.historyTitle")}
          meta={groups.history.length}
          empty={
            <CourierEmptyState
              icon={History}
              title={t("delivery.courierApp.deliveries.historyTitle")}
              body={t("delivery.courierApp.deliveries.noHistory")}
            />
          }
          shipments={groups.history}
          dateFor={(shipment) => {
            const date =
              shipment.deliveredAt ??
              shipment.failedAt ??
              shipment.returnedAt ??
              shipment.cancelledAt;
            return date ? formatDate(date) : null;
          }}
          i18n={i18n}
        />
      ) : null}
    </>
  );
}

function DeliverySection({
  icon,
  title,
  meta,
  body,
  empty,
  shipments,
  dateFor,
  i18n,
}: {
  icon: typeof Package;
  title: string;
  meta: number;
  body?: ReactNode;
  empty: ReactNode;
  shipments: Awaited<ReturnType<typeof listCourierShipments>>;
  dateFor: (shipment: Awaited<ReturnType<typeof listCourierShipments>>[number]) => string | null;
  i18n: ServerI18n;
}) {
  const { t, locale } = i18n;

  return (
    <CourierPanel className="overflow-hidden">
      <CourierPanelHeading
        icon={icon}
        title={title}
        meta={<span className="text-xs text-muted-foreground tabular-nums">{meta}</span>}
      />
      {body}
      {shipments.length === 0 ? (
        empty
      ) : (
        <ul className="grid gap-3 p-4 sm:grid-cols-2 sm:p-5 xl:grid-cols-3">
          {shipments.map((shipment) => (
            <li key={shipment.id} className="min-w-0">
              <CourierDeliveryCard
                shipmentId={shipment.id}
                shipmentNumber={shipment.shipmentNumber}
                orderNumber={shipment.order.orderNumber}
                vendorName={shipment.vendor.name}
                pickupCity={shipment.pickupCity}
                dropoffCity={shipment.dropoffCity}
                dropoffRegion={shipment.dropoffRegion}
                status={shipment.status}
                fee={shipment.deliveryFee}
                currency={shipment.currency}
                locale={locale}
                packageLabel={t("delivery.common.packages", {
                  count: shipment.items.reduce((total, item) => total + item.quantity, 0),
                })}
                dateLabel={
                  dateFor(shipment)
                    ? t("delivery.courierApp.deliveries.closedOn", { date: dateFor(shipment)! })
                    : null
                }
                t={t}
              />
            </li>
          ))}
        </ul>
      )}
    </CourierPanel>
  );
}

function DeliveriesSkeleton() {
  return (
    <div role="status" aria-label="Loading">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="mt-2 h-4 w-72 max-w-full" />
      <Skeleton className="mt-5 h-14 w-full rounded-2xl" />
      <Skeleton className="mt-4 h-64 w-full rounded-[1.25rem]" />
      <span className="sr-only">Loading…</span>
    </div>
  );
}

export const instant = false;
