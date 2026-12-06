"use client";

import { AlertTriangle } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";

import { PageShell } from "@/components/storefront/page-shell";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";

export default function BuyerDeliveriesError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useT();

  useEffect(() => {
    // Only the digest is logged; shipment and buyer data stay out of the console.
    console.error("Buyer delivery route error", error.digest ?? "no-digest");
  }, [error]);

  return (
    <PageShell className="py-16 sm:py-24">
      <div className="max-w-xl border-t-2 border-clay pt-8">
        <p className="eyebrow flex items-center gap-2 text-clay">
          <AlertTriangle className="size-4" aria-hidden="true" />
          {t("common.somethingWrong")}
        </p>
        <h1 className="mt-3 font-display text-3xl leading-tight font-medium tracking-[-0.03em] text-balance sm:text-4xl">
          {t("delivery.buyer.errorTitle")}
        </h1>
        <p className="mt-4 text-sm leading-6 text-muted-foreground">
          {t("delivery.buyer.errorBody")}
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button onClick={reset}>{t("common.retry")}</Button>
          <Button asChild variant="secondary">
            <Link href="/account/deliveries">{t("delivery.buyer.backToDeliveries")}</Link>
          </Button>
        </div>
      </div>
    </PageShell>
  );
}
