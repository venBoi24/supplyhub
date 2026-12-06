import { Package } from "lucide-react";
import Image from "next/image";
import Link from "next/link";

import { ProductStatusBadge } from "@/components/vendor/product-status-badge";
import { StudioPanel } from "@/components/vendor/studio-panel";
import { formatMoney } from "@/features/catalog/money";
import type { CatalogImage } from "@/features/catalog/types";
import type { ProductStatus } from "@/generated/prisma/enums";
import { getServerI18n } from "@/i18n/server";

export interface StudioRecentListing {
  id: string;
  name: string;
  priceCents: number;
  currency: string;
  stock: number;
  status: ProductStatus;
  image: CatalogImage | null;
}

/**
 * The last listings this seller touched.
 *
 * `listVendorProducts` orders by `updatedAt` descending, so this is a recency list and says so. The
 * panel used to be titled "Top objects", which promised performance data nothing in the query
 * measured — there is no sales attribution per product.
 */
export async function StudioRecentListings({
  products,
}: {
  products: readonly StudioRecentListing[];
}) {
  const { t } = await getServerI18n();
  const shown = products.slice(0, 4);

  return (
    <StudioPanel
      id="studio-recent-listings-heading"
      eyebrow={t("studio.recentlyUpdatedEyebrow")}
      title={t("studio.recentlyUpdated")}
      bodyClassName={shown.length ? "px-3 py-1.5" : ""}
      action={
        products.length ? (
          <Link
            href="/vendor/products"
            className="rounded-sm text-xs text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none"
          >
            {t("studio.manage")}
          </Link>
        ) : null
      }
    >
      {shown.length === 0 ? (
        <div className="py-2 text-center">
          <p className="text-[0.8125rem] font-medium">{t("studio.noObjects")}</p>
          <p className="mx-auto mt-1 max-w-xs text-xs leading-5 text-muted-foreground">
            {t("studio.recentlyUpdatedEmptyBody")}
          </p>
          <Link
            href="/vendor/products/new"
            className="mt-3 inline-flex h-9 items-center justify-center rounded-md bg-accent px-3.5 text-[0.8125rem] font-medium transition-colors hover:bg-accent/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none"
          >
            {t("studio.addFirstObject")}
          </Link>
        </div>
      ) : (
        <ul className="min-w-0">
          {shown.map((product) => (
            <li key={product.id} className="border-b border-border last:border-b-0">
              <Link
                href={`/vendor/products/${product.id}`}
                className="flex items-center gap-3 py-2.5 transition-colors hover:text-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none"
              >
                <span className="relative grid size-9 shrink-0 place-items-center overflow-hidden rounded-md bg-sand-soft">
                  {product.image ? (
                    <Image
                      src={product.image.src}
                      alt={product.image.alt}
                      fill
                      sizes="36px"
                      className="object-cover"
                    />
                  ) : (
                    <Package className="size-4 text-sand-ink/60" aria-hidden="true" />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium">{product.name}</span>
                  <span className="mt-0.5 block text-[0.6563rem] text-muted-foreground tabular-nums">
                    {formatMoney(product.priceCents, product.currency)} ·{" "}
                    {t("studio.inStock", { count: product.stock })}
                  </span>
                </span>
                <ProductStatusBadge status={product.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </StudioPanel>
  );
}
