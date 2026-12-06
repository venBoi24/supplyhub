import type { Metadata } from "next";
import { PackageSearch } from "lucide-react";
import Link from "next/link";

import { PageShell } from "@/components/storefront/page-shell";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { getServerI18n } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.buyer.missingTitle"),
    robots: { index: false, follow: false },
  };
}

/**
 * Returned for both "does not exist" and "belongs to another buyer" so the page never
 * reveals whether a shipment id exists for someone else.
 */
export default async function BuyerShipmentNotFound() {
  const { t } = await getServerI18n();

  return (
    <PageShell className="pt-10 sm:pt-14">
      <EmptyState
        icon={<PackageSearch className="size-5" aria-hidden="true" />}
        title={t("delivery.buyer.missingTitle")}
        description={t("delivery.buyer.missingBody")}
      >
        <Button asChild>
          <Link href="/account/deliveries">{t("delivery.buyer.backToDeliveries")}</Link>
        </Button>
        <Button asChild variant="secondary">
          <Link href="/account/orders">{t("delivery.buyer.viewOrders")}</Link>
        </Button>
      </EmptyState>
    </PageShell>
  );
}

export const instant = false;
