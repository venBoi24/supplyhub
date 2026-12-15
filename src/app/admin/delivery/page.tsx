import type { Metadata } from "next";
import {
  ClipboardCheck,
  FileCheck2,
  Flag,
  Handshake,
  IdCard,
  MapPinned,
  PackageSearch,
  ShieldCheck,
  Store,
  Truck,
  UserCog,
  Users,
} from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { ActionForm } from "@/components/delivery/action-form";
import { ShipmentStatusBadge } from "@/components/delivery/shipment-status-badge";
import { Skeleton } from "@/components/ui/skeleton";
import { expireAssignmentsAction } from "@/features/delivery/actions";
import {
  getDeliveryOpsCounts,
  getDeliveryOverview,
  listDocumentQueue,
  listIdentityReviews,
  listLiveShipments,
  listPendingCompanyApplications,
  listPendingCourierApplications,
} from "@/server/delivery/queries";
import { requireAdmin } from "@/server/auth/guards";
import { getServerI18n } from "@/i18n/server";

import { AuditDoor, DeliveryNav, KpiTile, Section, SectionLink, SummaryRow } from "./_ui/panels";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.admin.title"),
    description: t("delivery.admin.intro"),
    robots: { index: false, follow: false },
  };
}

export default function AdminDeliveryPage() {
  return (
    <Suspense fallback={<AdminSkeleton />}>
      <AdminContent />
    </Suspense>
  );
}

async function AdminContent() {
  const { t, formatTime } = await getServerI18n();
  await requireAdmin();
  const [overview, courierQueue, companyQueue, documents, identityReviews, ops, live] =
    await Promise.all([
      getDeliveryOverview(),
      listPendingCourierApplications(),
      listPendingCompanyApplications(),
      listDocumentQueue(),
      listIdentityReviews(),
      getDeliveryOpsCounts(),
      listLiveShipments(),
    ]);

  return (
    <div className="px-4 py-6 sm:px-6 lg:px-8">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] sm:text-[1.75rem]">
            {t("delivery.admin.title")}
          </h1>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground sm:text-[0.8125rem]">
            {t("delivery.admin.intro")}
          </p>
        </div>
        <ActionForm
          action={expireAssignmentsAction}
          submitLabel={t("delivery.admin.expireOffers")}
          pendingLabel={t("delivery.common.saving")}
          variant="secondary"
          hideMessage
        />
      </div>

      <DeliveryNav active="/admin/delivery" t={t} />

      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <KpiTile
          href="/admin/delivery/shipments?scope=active"
          label={t("delivery.admin.kpiActive")}
          value={overview.activeShipments}
        />
        <KpiTile
          href="/admin/delivery/shipments?scope=matching"
          label={t("delivery.admin.kpiMatching")}
          value={overview.matchingShipments}
        />
        <KpiTile
          href="/admin/delivery/shipments?scope=delivered"
          label={t("delivery.admin.kpiDelivered")}
          value={overview.delivered}
        />
        <KpiTile
          href="/admin/delivery/shipments?scope=failed"
          label={t("delivery.admin.kpiFailed")}
          value={overview.failed}
        />
        <KpiTile
          href="/admin/delivery/reviews"
          label={t("delivery.admin.kpiPending")}
          value={
            courierQueue.length + identityReviews.length + companyQueue.length + documents.length
          }
        />
      </div>

      <div className="mt-3 grid items-start gap-3 lg:grid-cols-2">
        <Section icon={UserCog} title={t("delivery.admin.driverManagement")}>
          <ul className="divide-y divide-border">
            <SummaryRow
              icon={Users}
              label={t("delivery.admin.independentDrivers")}
              hint={t("delivery.admin.independentDriversHint")}
              value={overview.independentDrivers}
              href="/admin/delivery/drivers/independent"
              linkLabel={t("delivery.admin.viewAll")}
            />
            <SummaryRow
              icon={Store}
              label={t("delivery.admin.sellerManagedDrivers")}
              hint={t("delivery.admin.sellerManagedDriversHint")}
              value={overview.sellerManagedDrivers}
              href="/admin/delivery/drivers/seller-managed"
              linkLabel={t("delivery.admin.viewAll")}
            />
          </ul>
        </Section>

        <Section icon={ShieldCheck} title={t("delivery.admin.verificationApplications")}>
          <ul className="divide-y divide-border">
            <SummaryRow
              icon={Users}
              label={t("delivery.admin.navCourierApplications")}
              hint={t("delivery.admin.courierApplicationsIntro")}
              value={overview.courierApplications}
              href="/admin/delivery/couriers"
              linkLabel={t("delivery.admin.viewAll")}
            />
            <SummaryRow
              icon={IdCard}
              label={t("delivery.admin.identityReviews")}
              value={identityReviews.length}
              href="/admin/delivery/reviews#identity"
              linkLabel={t("delivery.admin.viewAll")}
            />
            <SummaryRow
              icon={FileCheck2}
              label={t("delivery.admin.companyApplications")}
              value={companyQueue.length}
              href="/admin/delivery/reviews#companies"
              linkLabel={t("delivery.admin.viewAll")}
            />
            <SummaryRow
              icon={ClipboardCheck}
              label={t("delivery.admin.documentReviews")}
              value={documents.length}
              href="/admin/delivery/reviews#documents"
              linkLabel={t("delivery.admin.viewAll")}
            />
          </ul>
        </Section>
      </div>

      <div className="mt-3">
        <Section
          icon={Truck}
          title={t("delivery.admin.shipmentMonitoring")}
          action={
            <SectionLink
              href="/admin/delivery/shipments"
              label={t("delivery.admin.viewAllShipments")}
            />
          }
        >
          <ul className="divide-y divide-border">
            <SummaryRow
              icon={PackageSearch}
              label={t("delivery.admin.kpiMatching")}
              hint={t("delivery.preview.admin.matchingHint")}
              value={overview.matchingShipments}
              href="/admin/delivery/shipments?scope=matching"
              linkLabel={t("delivery.admin.viewAll")}
            />
            <SummaryRow
              icon={Truck}
              label={t("delivery.admin.inTransitActive")}
              value={overview.activeShipments}
              href="/admin/delivery/shipments?scope=active"
              linkLabel={t("delivery.admin.viewAll")}
            />
            <SummaryRow
              icon={ClipboardCheck}
              label={t("delivery.admin.completedDelivered")}
              value={overview.delivered}
              href="/admin/delivery/shipments?scope=delivered"
              linkLabel={t("delivery.admin.viewAll")}
            />
            <SummaryRow
              icon={FileCheck2}
              label={t("delivery.admin.failedReturned")}
              value={overview.failed}
              href="/admin/delivery/shipments?scope=failed"
              linkLabel={t("delivery.admin.viewAll")}
            />
          </ul>
        </Section>
      </div>

      <div className="mt-3">
        <Section
          icon={MapPinned}
          title={t("delivery.admin.liveTracking")}
          action={
            <SectionLink
              href="/admin/delivery/shipments?scope=active"
              label={t("delivery.admin.viewAll")}
            />
          }
        >
          {live.length === 0 ? (
            <p className="px-4 py-8 text-center text-xs text-muted-foreground">
              {t("delivery.admin.liveEmpty")}
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {live.map((shipment) => {
                const courier = shipment.assignments[0]?.courier ?? null;
                const fixAt = courier?.lastLocationAt ?? null;

                return (
                  <li key={shipment.id}>
                    <Link
                      href={`/admin/delivery/shipments/${shipment.id}`}
                      className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3.5 transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block font-mono text-xs font-medium tabular-nums">
                          {shipment.shipmentNumber}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {shipment.vendor.name} → {shipment.dropoffCity}
                        </span>
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {courier?.legalName ?? t("delivery.admin.notAssigned")}
                      </span>
                      <span className="text-[0.6875rem] text-muted-foreground tabular-nums">
                        {fixAt
                          ? t("delivery.admin.liveUpdated", { time: formatTime(fixAt) })
                          : t("delivery.admin.liveNoFix")}
                      </span>
                      <ShipmentStatusBadge status={shipment.status} t={t} />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Section>
      </div>

      <div className="mt-3">
        <Section icon={Flag} title={t("delivery.admin.opsTitle")}>
          <ul className="divide-y divide-border">
            <SummaryRow
              icon={Flag}
              label={t("delivery.admin.opsOpenDisputes")}
              hint={t("delivery.admin.opsOpenDisputesHint")}
              value={ops.openDisputes}
              href="/admin/delivery/disputes"
              linkLabel={t("delivery.admin.viewAll")}
            />
            <SummaryRow
              icon={Handshake}
              label={t("delivery.admin.opsPendingHandovers")}
              hint={t("delivery.admin.opsPendingHandoversHint")}
              value={ops.pendingHandovers}
              href="/admin/delivery/shipments?scope=active"
              linkLabel={t("delivery.admin.viewAll")}
            />
            <SummaryRow
              icon={ClipboardCheck}
              label={t("delivery.admin.opsAwaitingCompletion")}
              hint={t("delivery.admin.opsAwaitingCompletionHint")}
              value={ops.awaitingCompletion}
              href="/admin/delivery/shipments?scope=active"
              linkLabel={t("delivery.admin.viewAll")}
            />
          </ul>
        </Section>
      </div>

      <div className="mt-3">
        <AuditDoor
          icon={ClipboardCheck}
          title={t("delivery.admin.recentAudit")}
          href="/admin/delivery/audit"
          linkLabel={t("delivery.admin.viewAllAudit")}
        />
      </div>
    </div>
  );
}

async function AdminSkeleton() {
  const { t } = await getServerI18n();
  return (
    <div role="status" aria-label={t("common.loading")} className="px-4 py-6 sm:px-6 lg:px-8">
      <Skeleton className="h-7 w-56" />
      <Skeleton className="mt-2 h-3.5 w-80 max-w-full" />
      <Skeleton className="mt-4 h-9 w-full max-w-2xl" />
      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-24 w-full rounded-xl" />
        ))}
      </div>
      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <Skeleton className="h-44 w-full rounded-xl" />
        <Skeleton className="h-44 w-full rounded-xl" />
      </div>
      <Skeleton className="mt-3 h-52 w-full rounded-xl" />
      <Skeleton className="mt-3 h-14 w-full rounded-xl" />
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
