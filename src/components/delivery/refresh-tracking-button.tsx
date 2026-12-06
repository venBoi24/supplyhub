"use client";

import { RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";
import { cn } from "@/lib/utils/cn";

/**
 * Re-runs the server render for the current route so the buyer sees the latest
 * shipment status. It does not poll and does not fabricate tracking updates.
 */
export function RefreshTrackingButton({ className }: { className?: string }) {
  const t = useT();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className={className}
        disabled={pending}
        onClick={() => {
          startTransition(() => {
            router.refresh();
          });
        }}
      >
        <RefreshCw
          className={cn("size-4", pending && "animate-spin motion-reduce:animate-none")}
          aria-hidden="true"
        />
        {pending ? t("delivery.buyer.refreshing") : t("delivery.buyer.refresh")}
      </Button>
      <span role="status" aria-live="polite" className="sr-only">
        {pending ? t("delivery.buyer.refreshing") : ""}
      </span>
    </>
  );
}
