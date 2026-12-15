import type { Metadata } from "next";
import { ClipboardList, Eye, FilePen, Package, PackageX, Plus, TriangleAlert } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";

import { CourierTabStrip } from "@/components/delivery/courier-ui";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import { ProductStatusBadge } from "@/components/vendor/product-status-badge";
import { StudioPageHead } from "@/components/vendor/studio-page-head";
import { formatMoney } from "@/features/catalog/money";
import {
  getStudioProductStats,
  getVendorProductSales,
  listVendorProducts,
  STUDIO_PRODUCT_SHELVES,
  type StudioProductShelf,
  type StudioProductStats,
} from "@/features/catalog/vendor-queries";
import { getServerI18n } from "@/i18n/server";
import { requireVendorStudioRead } from "@/server/auth/guards";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("studio.productsTitle"),
    description: t("studio.productsDescription"),
    robots: { index: false, follow: false },
  };
}

function searchParamValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/* Each label is the one the same object already wears elsewhere: the status badge, the stock pill. */
const SHELF_LABEL_KEYS: Record<StudioProductShelf, string> = {
  all: "common.all",
  published: "studio.status.published",
  review: "studio.status.inReview",
  draft: "studio.status.draft",
  low: "common.lowStock",
  out: "common.soldOut",
};

const SHELF_ICONS: Record<StudioProductShelf, typeof Package> = {
  all: ClipboardList,
  published: Eye,
  review: FilePen,
  draft: Package,
  low: TriangleAlert,
  out: PackageX,
};

/** Every badge reads the stats query that the shelf `where` clause is derived from. */
const SHELF_COUNTS: Record<StudioProductShelf, (stats: StudioProductStats) => number> = {
  all: (stats) => stats.total,
  published: (stats) => stats.published,
  review: (stats) => stats.pendingReview,
  draft: (stats) => stats.drafts,
  low: (stats) => stats.lowStock,
  out: (stats) => stats.outOfStock,
};

export default function StudioProductsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense fallback={<ProductsSkeleton />}>
      <ProductsContent searchParams={searchParams} />
    </Suspense>
  );
}

async function ProductsContent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ t }, { vendorId, canTrade }, params] = await Promise.all([
    getServerI18n(),
    requireVendorStudioRead("/vendor/products"),
    searchParams,
  ]);
  const requested = searchParamValue(params.shelf);
  const shelf: StudioProductShelf = STUDIO_PRODUCT_SHELVES.includes(requested as StudioProductShelf)
    ? (requested as StudioProductShelf)
    : "all";

  const [products, stats, sales] = await Promise.all([
    listVendorProducts(vendorId, shelf),
    getStudioProductStats(vendorId),
    getVendorProductSales(vendorId),
  ]);

  const EmptyShelfIcon = shelf === "all" ? Package : SHELF_ICONS[shelf];
  const published = searchParamValue(params.published) === "1";
  const archived = searchParamValue(params.archived) === "1";
  const deleted = searchParamValue(params.deleted) === "1";

  return (
    <>
      <StudioPageHead
        title={t("studio.products")}
        description={t("studio.catalogSummary", {
          count: stats.total,
          objects: stats.total === 1 ? t("nav.object") : t("nav.objects"),
          published: stats.published,
        })}
        action={
          canTrade ? (
            <Button asChild size="sm">
              <Link href="/vendor/products/new">
                <Plus className="size-4" aria-hidden="true" />
                {t("studio.addObject")}
              </Link>
            </Button>
          ) : null
        }
      />

      <CourierTabStrip
        label={t("studio.productsShelf.aria")}
        active={shelf}
        tabs={STUDIO_PRODUCT_SHELVES.map((value) => ({
          key: value,
          href: value === "all" ? "/vendor/products" : `/vendor/products?shelf=${value}`,
          label: t(SHELF_LABEL_KEYS[value]),
          count: SHELF_COUNTS[value](stats),
          icon: SHELF_ICONS[value],
        }))}
      />

      {canTrade ? null : (
        <Notice tone="warning" className="mb-4">
          {t("studio.publishingLocked")}
        </Notice>
      )}

      {shelf === "all" && stats.lowStock + stats.outOfStock > 0 ? (
        <Notice tone="warning" className="mb-4">
          <Link
            href={
              stats.outOfStock > 0 ? "/vendor/products?shelf=out" : "/vendor/products?shelf=low"
            }
            className="underline underline-offset-4 hover:no-underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            {t("studio.productsShelf.stockAlert", {
              low: stats.lowStock,
              out: stats.outOfStock,
            })}
          </Link>
        </Notice>
      ) : null}

      {published ? (
        <Notice tone="success" className="mb-4">
          {t("studio.noticePublished")}
        </Notice>
      ) : null}
      {archived ? (
        <Notice tone="warning" className="mb-4">
          {t("studio.noticeArchived")}
        </Notice>
      ) : null}
      {deleted ? (
        <Notice tone="success" className="mb-4">
          {t("studio.noticeDraftDeleted")}
        </Notice>
      ) : null}

      {products.length === 0 ? (
        <EmptyState
          icon={<EmptyShelfIcon className="size-5 text-muted-foreground" aria-hidden="true" />}
          title={
            shelf === "all" ? t("studio.noObjectsTitle") : t("studio.productsShelf.emptyTitle")
          }
          description={
            shelf === "all" ? t("studio.noObjectsBody") : t("studio.productsShelf.emptyBody")
          }
        >
          {shelf === "all" ? (
            <Link
              href="/vendor/products/new"
              className="inline-flex h-10 items-center gap-2 rounded-md bg-accent px-4 text-sm font-medium text-accent-foreground transition-colors hover:bg-accent/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
            >
              <Plus className="size-4" aria-hidden="true" />
              {t("studio.createFirstObject")}
            </Link>
          ) : (
            <Link
              href="/vendor/products"
              className="inline-flex h-10 items-center gap-2 rounded-md border border-border-strong px-4 text-sm font-medium transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
            >
              <ClipboardList className="size-4" aria-hidden="true" />
              {t("studio.productsShelf.showAll")}
            </Link>
          )}
        </EmptyState>
      ) : (
        <ul className="space-y-2.5">
          {products.map((product) => {
            const sold = sales.get(product.id);

            return (
              <li key={product.id}>
                <Link
                  href={`/vendor/products/${product.id}`}
                  className="flex flex-wrap items-center gap-4 rounded-xl border border-border bg-surface p-3 transition-colors hover:border-border-strong hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none sm:flex-nowrap"
                >
                  <Image
                    src={product.image?.src ?? "/images/demo/placeholder.jpg"}
                    alt={product.image?.alt ?? ""}
                    width={64}
                    height={64}
                    className="size-16 shrink-0 rounded-lg object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{product.name}</p>
                    <p className="mt-1 font-mono text-[0.625rem] tracking-[0.12em] text-muted-foreground uppercase">
                      {product.sku} · {product.categoryName}
                    </p>
                  </div>
                  <div className="flex items-center gap-4 sm:flex-col sm:items-end sm:gap-1.5">
                    <ProductStatusBadge status={product.status} />
                    <p className="text-xs text-muted-foreground">
                      {formatMoney(product.priceCents, product.currency)} ·{" "}
                      {product.stock <= 0 ? (
                        <span className="font-medium text-danger">{t("common.soldOut")}</span>
                      ) : (
                        t("studio.unitsOnHand", {
                          count: product.stock,
                          units: product.stock === 1 ? t("common.piece") : t("common.pieces"),
                        })
                      )}
                      {sold && sold.units > 0 ? (
                        <>
                          {" · "}
                          <span className="whitespace-nowrap">
                            {t("studio.productsShelf.soldCount", { count: sold.units })}
                          </span>
                        </>
                      ) : null}
                    </p>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

async function ProductsSkeleton() {
  const { t } = await getServerI18n();

  return (
    <div role="status" aria-label={t("studio.loadingProducts")}>
      <div className="mb-5">
        <Skeleton className="h-7 w-32" />
        <Skeleton className="mt-2 h-3.5 w-64 max-w-full" />
      </div>
      <div className="space-y-2.5">
        {Array.from({ length: 5 }, (_, index) => (
          <Skeleton key={index} className="h-24 w-full rounded-xl" />
        ))}
      </div>
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
