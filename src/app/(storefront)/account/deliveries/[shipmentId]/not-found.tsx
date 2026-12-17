import type { Metadata } from "next";
import { PackageSearch } from "lucide-react";
import Link from "next/link";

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
 *
 * The buyer is not left here with a dead end: the actions lead back to the deliveries
 * list, to their orders, and to their account, which is the shell this page lives in.
 */
export default async function BuyerShipmentNotFound() {
  const { t } = await getServerI18n();

  return (
    <div className="py-6 lg:py-10">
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
        <Button asChild variant="ghost">
          <Link href="/account">{t("account.backToAccount")}</Link>
        </Button>
      </EmptyState>
    </div>
  );
}

export const instant = false;
