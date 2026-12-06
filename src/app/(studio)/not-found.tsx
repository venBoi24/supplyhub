import Link from "next/link";

import { Button } from "@/components/ui/button";
import { getServerI18n } from "@/i18n/server";

/**
 * Studio 404. The app-level not-found page wears storefront chrome — header, mega footer,
 * "browse the catalog" — which is the wrong way to end a seller screen. Inside the studio shell
 * only the message and the way back are needed.
 */
export default async function StudioNotFound() {
  const { t } = await getServerI18n();

  return (
    <div className="py-10 sm:py-14">
      <div className="max-w-xl border-t-2 border-clay pt-8">
        <p className="eyebrow text-muted-foreground">{t("notFound.code")}</p>
        <h1 className="mt-3 font-display text-3xl leading-tight font-medium tracking-[-0.03em] text-balance sm:text-4xl">
          {t("notFound.studioTitle")}
        </h1>
        <p className="mt-4 text-sm leading-6 text-muted-foreground">{t("notFound.studioBody")}</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button asChild>
            <Link href="/vendor">{t("error.backToStudio")}</Link>
          </Button>
          <Button asChild variant="secondary">
            <Link href="/vendor/products">{t("studio.products")}</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
