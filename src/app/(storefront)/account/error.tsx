"use client";

import { AlertTriangle } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";

import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";

/**
 * The account route's own failure boundary. It sits inside the account shell, so the
 * sidebar and the phone bar stay where the buyer left them and the recovery is one
 * tap away — a buyer whose orders failed to load must not be thrown back to the
 * storefront to find their way again.
 */
export default function AccountError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useT();

  useEffect(() => {
    // Only the digest is logged; buyer and order data stay out of the console.
    console.error("Account route error", error.digest ?? "no-digest");
  }, [error]);

  return (
    <div className="max-w-xl border-t-2 border-clay pt-8">
      <p className="eyebrow flex items-center gap-2 text-clay">
        <AlertTriangle className="size-4" aria-hidden="true" />
        {t("common.somethingWrong")}
      </p>
      <h1 className="mt-3 font-display text-3xl leading-tight font-medium tracking-[-0.03em] text-balance sm:text-4xl">
        {t("account.errorTitle")}
      </h1>
      <p className="mt-4 text-sm leading-6 text-muted-foreground">{t("account.errorBody")}</p>
      <div className="mt-8 flex flex-wrap gap-3">
        <Button onClick={reset}>{t("common.retry")}</Button>
        <Button asChild variant="secondary">
          <Link href="/account">{t("account.backToAccount")}</Link>
        </Button>
      </div>
    </div>
  );
}
