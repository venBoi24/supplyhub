import type { Metadata } from "next";
import Link from "next/link";
import { Users } from "lucide-react";
import { Suspense } from "react";

import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { reviewCourierApplicationAction } from "@/features/delivery/actions";
import {
  courierApplicationLifecycle,
  courierLifecycleLabelKey,
  courierLifecycleTone,
} from "@/features/delivery/courier-status";
import { VEHICLE_TYPE_LABEL_KEYS } from "@/features/delivery/status";
import { requireAdmin } from "@/server/auth/guards";
import { evaluateApprovalForSource } from "@/server/delivery/document-policy";
import {
  listAdminCourierApplications,
  type AdminCourierApplication,
  type AdminCourierApplicationFilter,
} from "@/server/delivery/queries";
import { getServerI18n, type ServerI18n } from "@/i18n/server";

import {
  CourierDecisionControls,
  CourierLicenceLine,
  CourierOwnershipLine,
  DeliveryNav,
  Empty,
  FilterTabs,
  Section,
} from "../_ui/panels";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.admin.courierApplicationsTitle"),
    description: t("delivery.admin.courierApplicationsIntro"),
    robots: { index: false, follow: false },
  };
}

export default function AdminCouriersPage(props: PageProps<"/admin/delivery/couriers">) {
  return (
    <Suspense fallback={<CouriersSkeleton />}>
      <CouriersContent searchParams={props.searchParams} />
    </Suspense>
  );
}

const FILTERS: readonly AdminCourierApplicationFilter[] = [
  "waiting",
  "draft",
  "approved",
  "resubmission",
  "closed",
  "all",
];

/**
 * The unfiltered queue is the page itself: an administrator who arrives here is asking "which
 * delivery people exist and what can I do about each one", so nobody is hidden behind a filter that
 * has to be guessed. "Waiting for review" stays the first tab for the daily pass.
 */
const DEFAULT_FILTER: AdminCourierApplicationFilter = "all";

const FILTER_LABEL_KEYS: Record<AdminCourierApplicationFilter, string> = {
  waiting: "delivery.admin.filterWaiting",
  draft: "delivery.admin.filterDraft",
  approved: "delivery.admin.filterApproved",
  resubmission: "delivery.admin.filterResubmission",
  closed: "delivery.admin.filterClosed",
  all: "delivery.admin.filterAll",
};

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function filterHref(value: AdminCourierApplicationFilter): string {
  return value === DEFAULT_FILTER
    ? "/admin/delivery/couriers"
    : `/admin/delivery/couriers?status=${value}`;
}

async function CouriersContent({
  searchParams,
}: {
  searchParams: PageProps<"/admin/delivery/couriers">["searchParams"];
}) {
  const { t, formatDate } = await getServerI18n();
  await requireAdmin();
  const params = await searchParams;
  const filter = FILTERS.find((value) => value === firstParam(params.status)) ?? DEFAULT_FILTER;
  const applications = await listAdminCourierApplications(filter);

  return (
    <div className="px-4 py-6 sm:px-6 lg:px-8">
      <div className="min-w-0">
        <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] sm:text-[1.75rem]">
          {t("delivery.admin.courierApplicationsTitle")}
        </h1>
        <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground sm:text-[0.8125rem]">
          {t("delivery.admin.courierApplicationsIntro")}
        </p>
      </div>

      <div className="mt-4">
        <DeliveryNav active="/admin/delivery/couriers" t={t} />
      </div>

      <div className="mt-4">
        <FilterTabs
          label={t("delivery.admin.applicationFilter")}
          links={FILTERS.map((value) => ({
            href: filterHref(value),
            label: t(FILTER_LABEL_KEYS[value]),
            active: value === filter,
          }))}
        />
      </div>

      <div className="mt-3">
        <Section
          icon={Users}
          title={t("delivery.admin.applicationCount", { count: applications.length })}
        >
          {applications.length === 0 ? (
            <Empty label={t("delivery.admin.emptyApplications")} />
          ) : (
            <ul className="divide-y divide-border">
              {applications.map((application) => (
                <ApplicationRow
                  key={application.id}
                  application={application}
                  t={t}
                  formatDate={formatDate}
                />
              ))}
            </ul>
          )}
        </Section>
      </div>
    </div>
  );
}

function ApplicationRow({
  application,
  t,
  formatDate,
}: {
  application: AdminCourierApplication;
  t: ServerI18n["t"];
  formatDate: ServerI18n["formatDate"];
}) {
  const courier = application.courier;
  const liveVehicle = courier.vehicles[0] ?? null;
  const lifecycle = courierApplicationLifecycle(courier.status, application.status);
  const readiness = evaluateApprovalForSource({
    registrationSource: courier.registrationSource,
    documents: application.documents,
    vehicleType: liveVehicle?.type ?? null,
    ownerType: liveVehicle?.ownerType ?? null,
    selfieSkipped: Boolean(courier.verificationSkippedAt),
  });
  const reviewOpen =
    application.status === "PENDING_REVIEW" || application.status === "UNDER_REVIEW";
  const vehicleReady = courier.registrationSource === "SELLER_MANAGED" || liveVehicle !== null;
  const readyToApprove = reviewOpen && readiness.ready && vehicleReady;
  const href = `/admin/delivery/couriers/${courier.id}`;

  return (
    <li className="px-4 py-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <Link
            href={href}
            className="rounded-sm text-sm font-medium text-accent underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            {courier.legalName}
          </Link>
          <p className="truncate text-xs text-muted-foreground">
            {courier.user.email} · {courier.phone}
          </p>
          <p className="text-xs text-muted-foreground">
            {courier.region}
            {courier.district ? `, ${courier.district}` : ""}
            {liveVehicle ? ` · ${t(VEHICLE_TYPE_LABEL_KEYS[liveVehicle.type])}` : ""}
          </p>
          <CourierLicenceLine courier={courier} t={t} />
          <CourierOwnershipLine vehicle={liveVehicle} t={t} />
          <p className="mt-1 text-[0.6875rem] text-muted-foreground">
            {application.submittedAt
              ? t("delivery.admin.submittedOn", { date: formatDate(application.submittedAt) })
              : t("delivery.admin.notSubmitted")}
          </p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <Badge tone={courierLifecycleTone(lifecycle)}>
            {t(courierLifecycleLabelKey(lifecycle, courier.registrationSource))}
          </Badge>
          {reviewOpen ? (
            <Badge tone={readyToApprove ? "success" : "neutral"}>
              {readyToApprove
                ? t("delivery.admin.readyToApprove")
                : t("delivery.admin.documentsPending")}
            </Badge>
          ) : null}
        </div>
      </div>

      <CourierDecisionControls
        decisionAction={reviewCourierApplicationAction}
        applicationId={application.id}
        applicationStatus={application.status}
        reviewOpen={reviewOpen}
        canApprove={readyToApprove}
        t={t}
      />

      <Link
        href={href}
        className="mt-3 inline-flex min-h-8 items-center rounded-md border border-border px-3 text-xs font-medium text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        {t("delivery.admin.reviewDocuments")}
      </Link>
    </li>
  );
}

async function CouriersSkeleton() {
  const { t } = await getServerI18n();
  return (
    <div role="status" aria-label={t("common.loading")} className="px-4 py-6 sm:px-6 lg:px-8">
      <Skeleton className="h-4 w-44" />
      <Skeleton className="mt-4 h-7 w-56" />
      <Skeleton className="mt-2 h-3.5 w-80 max-w-full" />
      <Skeleton className="mt-4 h-9 w-full max-w-lg" />
      <Skeleton className="mt-3 h-96 w-full rounded-xl" />
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
