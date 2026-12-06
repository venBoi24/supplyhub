"use client";

import Link from "next/link";
import { useEffect } from "react";

import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";

/**
 * Studio-scoped error boundary. Without it a seller route failure bubbles to the app-level
 * boundary, which apologises with storefront copy and offers to take the seller back to the
 * storefront they just left.
 */
export default function StudioError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useT();

  useEffect(() => {
    console.error("Studio route error", error.digest ?? "no-digest");
  }, [error]);

  return (
    <div className="py-10 sm:py-14">
      <div className="max-w-xl border-t-2 border-clay pt-8">
        <p className="eyebrow text-clay">{t("common.somethingWrong")}</p>
        <h1 className="mt-3 font-display text-3xl leading-tight font-medium tracking-[-0.03em] text-balance sm:text-4xl">
          {t("error.studioTitle")}
        </h1>
        <p className="mt-4 text-sm leading-6 text-muted-foreground">{t("error.studioBody")}</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button onClick={reset}>{t("common.retry")}</Button>
          <Button asChild variant="secondary">
            <Link href="/vendor">{t("error.backToStudio")}</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
