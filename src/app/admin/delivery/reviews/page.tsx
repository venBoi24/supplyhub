import type { Metadata } from "next";
import Link from "next/link";
import { IdCard, Users } from "lucide-react";
import { Suspense } from "react";

import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { APPLICATION_STATUS_LABEL_KEYS } from "@/features/delivery/status";
import { requireAdmin } from "@/server/auth/guards";
import {
  listDocumentQueue,
  listIdentityReviews,
  listPendingCompanyApplications,
  listPendingCourierApplications,
} from "@/server/delivery/queries";
import { getServerI18n } from "@/i18n/server";

import { IdentityReviewRow } from "../_ui/documents";
import { DeliveryNav, Empty, Section } from "../_ui/panels";
import { CompanyReviewSection, DocumentReviewSection } from "../_ui/queues";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.admin.reviewsTitle"),
    description: t("delivery.admin.reviewsIntro"),
    robots: { index: false, follow: false },
  };
}

export default function AdminReviewsPage() {
  return (
    <Suspense fallback={<ReviewsSkeleton />}>
      <ReviewsContent />
    </Suspense>
  );
}

async function ReviewsContent() {
  const { t, formatDate } = await getServerI18n();
  await requireAdmin();
  const [courierQueue, identityReviews, companyQueue, documents] = await Promise.all([
    listPendingCourierApplications(),
    listIdentityReviews(),
    listPendingCompanyApplications(),
    listDocumentQueue(),
  ]);

  return (
    <div className="px-4 py-6 sm:px-6 lg:px-8">
      <div className="min-w-0">
        <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] sm:text-[1.75rem]">
          {t("delivery.admin.reviewsTitle")}
        </h1>
        <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground sm:text-[0.8125rem]">
          {t("delivery.admin.reviewsIntro")}
        </p>
      </div>

      <div className="mt-4">
        <DeliveryNav active="/admin/delivery/reviews" t={t} />
      </div>

      <div className="mt-4 grid gap-3">
        <Section
          icon={Users}
          title={t("delivery.admin.courierQueue", { count: courierQueue.length })}
          id="couriers"
        >
          {courierQueue.length === 0 ? (
            <Empty label={t("delivery.admin.emptyQueue")} />
          ) : (
            <ul className="divide-y divide-border">
              {courierQueue.map((application) => (
                <li key={application.id} className="px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <Link
                        href={`/admin/delivery/couriers/${application.courier.id}`}
                        className="rounded-sm text-sm font-medium text-accent underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      >
                        {application.courier.legalName}
                      </Link>
                      <p className="truncate text-xs text-muted-foreground">
                        {application.courier.user.email} · {application.courier.phone}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge tone="neutral">
                        {t(APPLICATION_STATUS_LABEL_KEYS[application.status])}
                      </Badge>
                      <Link
                        href={`/admin/delivery/couriers/${application.courier.id}`}
                        className="inline-flex min-h-8 items-center rounded-md border border-border px-3 text-xs font-medium text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      >
                        {t("delivery.admin.reviewDocuments")}
                      </Link>
                    </div>
                  </div>
                  <p className="mt-1 text-[0.6875rem] text-muted-foreground">
                    {application.submittedAt
                      ? t("delivery.admin.submittedOn", {
                          date: formatDate(application.submittedAt),
                        })
                      : t("delivery.admin.notSubmitted")}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section
          icon={IdCard}
          title={t("delivery.admin.identityQueue", { count: identityReviews.length })}
          id="identity"
        >
          {identityReviews.length === 0 ? (
            <Empty label={t("delivery.admin.emptyQueue")} />
          ) : (
            <ul className="divide-y divide-border">
              {identityReviews.map((review) => (
                <IdentityReviewRow key={review.id} review={review} t={t} formatDate={formatDate} />
              ))}
            </ul>
          )}
        </Section>

        <CompanyReviewSection companies={companyQueue} t={t} id="companies" />

        <DocumentReviewSection documents={documents} t={t} formatDate={formatDate} id="documents" />
      </div>
    </div>
  );
}

async function ReviewsSkeleton() {
  const { t } = await getServerI18n();
  return (
    <div role="status" aria-label={t("common.loading")} className="px-4 py-6 sm:px-6 lg:px-8">
      <Skeleton className="h-4 w-44" />
      <Skeleton className="mt-4 h-7 w-48" />
      <Skeleton className="mt-2 h-3.5 w-80 max-w-full" />
      <Skeleton className="mt-5 h-72 w-full rounded-xl" />
      <Skeleton className="mt-3 h-72 w-full rounded-xl" />
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
