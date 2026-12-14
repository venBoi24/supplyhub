import type { Metadata } from "next";
import { Star } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import {
  CourierEmptyState,
  CourierPageHeader,
  CourierPanel,
} from "@/components/delivery/courier-ui";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getServerI18n } from "@/i18n/server";
import { requireApprovedCourier } from "@/server/auth/guards";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.courierApp.reviews.title"),
    description: t("delivery.courierApp.reviews.description"),
    robots: { index: false, follow: false },
  };
}

export default function CourierReviewsPage() {
  return (
    <Suspense fallback={<ReviewsSkeleton />}>
      <ReviewsContent />
    </Suspense>
  );
}

async function ReviewsContent() {
  const [{ t }] = await Promise.all([getServerI18n(), requireApprovedCourier("/courier/reviews")]);

  return (
    <>
      <CourierPageHeader
        eyebrow={t("delivery.courierApp.reviews.eyebrow")}
        title={t("delivery.courierApp.reviews.title")}
        description={t("delivery.courierApp.reviews.description")}
      />

      <CourierPanel className="overflow-hidden">
        <CourierEmptyState
          icon={Star}
          title={t("delivery.courierApp.reviews.unavailableTitle")}
          body={t("delivery.courierApp.reviews.unavailableBody")}
          action={
            <Button asChild variant="secondary" size="sm">
              <Link href="/courier/deliveries">{t("delivery.courierApp.deliveries.title")}</Link>
            </Button>
          }
        />
      </CourierPanel>
    </>
  );
}

function ReviewsSkeleton() {
  return (
    <div role="status" aria-label="Loading">
      <Skeleton className="h-8 w-36" />
      <Skeleton className="mt-2 h-4 w-64 max-w-full" />
      <Skeleton className="mt-5 h-64 w-full rounded-2xl" />
      <span className="sr-only">Loading…</span>
    </div>
  );
}

export const instant = false;
