import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { FilterChip } from "@/components/storefront/filter-chip";
import { PageShell } from "@/components/storefront/page-shell";
import { Pagination } from "@/components/storefront/pagination";
import { ProductGrid } from "@/components/storefront/product-grid";
import { CatalogPageSkeleton } from "@/components/storefront/skeletons";
import { SortLinks } from "@/components/storefront/sort-links";
import {
  getCategoryBySlug,
  listCategorySummaries,
  listProductPage,
} from "@/features/catalog/queries";
import { parseCatalogQuery } from "@/features/catalog/search-params";
import { getServerI18n } from "@/i18n/server";

export async function generateMetadata({
  params,
}: PageProps<"/categories/[slug]">): Promise<Metadata> {
  const { t } = await getServerI18n();
  const { slug } = await params;
  const category = await getCategoryBySlug(slug);

  if (!category) {
    return { title: t("products.departmentNotFoundTitle") };
  }

  return {
    title: category.name,
    description: category.description,
    alternates: { canonical: `/categories/${category.slug}` },
  };
}

export default function CategoryPage({ params, searchParams }: PageProps<"/categories/[slug]">) {
  return (
    <Suspense fallback={<CatalogPageSkeleton />}>
      <CategoryContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function CategoryContent({
  params,
  searchParams,
}: {
  params: PageProps<"/categories/[slug]">["params"];
  searchParams: PageProps<"/categories/[slug]">["searchParams"];
}) {
  const { slug } = await params;
  const [{ t }, category] = await Promise.all([getServerI18n(), getCategoryBySlug(slug)]);

  if (!category) {
    notFound();
  }

  const rawQuery = await searchParams;
  const query = parseCatalogQuery(rawQuery);
  const [results, categories] = await Promise.all([
    listProductPage({ category: category.slug, sort: query.sort, page: query.page }),
    listCategorySummaries(),
  ]);
  const banner = category.images[0] ?? (category.coverImageUrl
    ? { src: category.coverImageUrl, alt: category.name, width: 1200, height: 514 }
    : undefined);

  return (
    <PageShell className="pt-10 sm:pt-14">
      {banner ? (
        <div className="relative mb-8 overflow-hidden rounded-2xl border border-border bg-surface-muted">
          <Image
            src={banner.src}
            alt={banner.alt}
            width={banner.width}
            height={banner.height}
            priority
            sizes="100vw"
            className="aspect-[21/9] w-full object-cover"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent"
          />
          <div className="absolute inset-x-0 bottom-0 p-6 text-white sm:p-8">
            <p className="eyebrow text-white/70">{t("products.department")}</p>
            <h1 className="mt-2 font-display text-3xl font-semibold tracking-[-0.03em] sm:text-4xl">
              {category.name}
            </h1>
          </div>
        </div>
      ) : null}
      <nav
        aria-label={t("common.breadcrumb")}
        className="flex flex-wrap items-center gap-2 text-xs"
      >
        <Link
          href="/products"
          className="text-muted-foreground transition-colors hover:text-foreground"
        >
          {t("footer.allObjects")}
        </Link>
        <span aria-hidden="true" className="text-border-strong">
          /
        </span>
        <span aria-current="page" className="text-foreground">
          {category.name}
        </span>
      </nav>

      <div className="mt-6 flex flex-col gap-8 border-b border-border pb-8 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-2xl">
          <p className="eyebrow text-muted-foreground">
            {t("products.departmentCount", {
              department: t("products.department"),
              count: category.productCount,
              pieces: category.productCount === 1 ? t("common.piece") : t("common.pieces"),
            })}
          </p>
          <h1 className="mt-3 font-display text-4xl leading-none font-medium tracking-[-0.04em] sm:text-5xl">
            {category.name}
          </h1>
          <p className="mt-3 font-display text-xl font-medium tracking-[-0.02em] text-muted-foreground">
            {category.headline}
          </p>
          <p className="mt-4 max-w-xl text-sm leading-6 text-muted-foreground">
            {category.description}
          </p>
        </div>

        <nav aria-label={t("nav.departments")} className="flex flex-wrap gap-2">
          <FilterChip href="/products" active={false}>
            {t("footer.allObjects")}
          </FilterChip>
          {categories.map((item) => (
            <FilterChip
              key={item.slug}
              href={`/categories/${item.slug}`}
              active={item.slug === category.slug}
            >
              {item.name}
            </FilterChip>
          ))}
        </nav>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 py-4">
        <p className="text-xs text-muted-foreground">
          {t("products.objectCount", {
            count: results.total,
            objects: results.total === 1 ? t("nav.object") : t("nav.objects"),
          })}
        </p>
        <SortLinks pathname={`/categories/${category.slug}`} query={{ ...query, page: 1 }} />
      </div>

      <div className="pb-4">
        <ProductGrid products={results.items} priorityCount={3} />
        <Pagination
          pathname={`/categories/${category.slug}`}
          query={query}
          page={results.page}
          pageCount={results.pageCount}
        />
      </div>
    </PageShell>
  );
}

export const instant = false;
