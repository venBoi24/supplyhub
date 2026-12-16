import "server-only";

import { connection } from "next/server";

import type { OrderStatus, ProductStatus } from "@/generated/prisma/enums";
import { getDatabase } from "@/server/db/client";
import { mediaUrlForKey } from "@/server/storage/keys";

import { LOW_STOCK_THRESHOLD } from "./availability";
import { decimalToCents } from "./money";
import type { CatalogImage } from "./types";

export interface StudioProductSummary {
  id: string;
  name: string;
  slug: string;
  status: ProductStatus;
  sku: string;
  priceCents: number;
  currency: string;
  stock: number;
  featured: boolean;
  updatedAt: Date;
  categoryName: string;
  image: CatalogImage | null;
}

/**
 * The shelves a seller sorts their own catalogue into. Each one is only a `where` clause on the same rows,
 * so a tab badge and the list beneath it come from one rule: a shelf can never promise objects it does not
 * show. `low` and `out` ignore listing status on purpose — stock that cannot sell is a problem whether or
 * not the object is live on the storefront.
 */
export const STUDIO_PRODUCT_SHELVES = [
  "all",
  "published",
  "review",
  "draft",
  "low",
  "out",
] as const;

export type StudioProductShelf = (typeof STUDIO_PRODUCT_SHELVES)[number];

function productShelfWhere(shelf: StudioProductShelf) {
  switch (shelf) {
    case "published":
      return { status: "PUBLISHED" as ProductStatus };
    case "review":
      return { status: "PENDING_REVIEW" as ProductStatus };
    case "draft":
      return { status: "DRAFT" as ProductStatus };
    case "low":
      return { stock: { gt: 0, lte: LOW_STOCK_THRESHOLD } };
    case "out":
      return { stock: { lte: 0 } };
    default:
      return {};
  }
}

/** The `in` list has to be mutable for Prisma, so it cannot be inline in an `as const` query. */
const SALE_STATUSES: OrderStatus[] = ["UNPAID", "PAID", "PROCESSING", "SHIPPED", "DELIVERED"];

export interface StudioProductSales {
  units: number;
  cents: number;
  currency: string;
}

/**
 * What each object has actually sold, counted from the `order_items` snapshots of the shop's own sold
 * orders — the same states the receipts ledger issues in. Because it reads the snapshot rather than the
 * product, a figure keeps saying what the object sold at the time, and rows whose product has since been
 * deleted are left out: there is no listing left to report a figure against.
 */
export async function getVendorProductSales(
  vendorId: string,
): Promise<Map<string, StudioProductSales>> {
  await connection();

  const grouped = await getDatabase().orderItem.groupBy({
    by: ["productId", "currency"],
    where: {
      productId: { not: null },
      vendorOrder: { vendorId, status: { in: SALE_STATUSES } },
    },
    _sum: { quantity: true, lineTotal: true },
  });

  const sales = new Map<string, StudioProductSales>();
  for (const row of grouped) {
    if (!row.productId) continue;
    const previous = sales.get(row.productId);
    sales.set(row.productId, {
      units: (previous?.units ?? 0) + (row._sum.quantity ?? 0),
      cents: (previous?.cents ?? 0) + decimalToCents(row._sum.lineTotal ?? 0),
      currency: previous?.currency ?? row.currency,
    });
  }

  return sales;
}

export interface StudioProductDetail extends StudioProductSummary {
  categoryId: string;
  summary: string;
  description: string;
  makerNote: string;
  materials: string[];
  dimensions: string;
  care: string;
  compareAtPriceCents: number | null;
  reviewNote: string | null;
  images: Array<CatalogImage & { id: string; sortOrder: number }>;
  movements: Array<{
    id: string;
    delta: number;
    reason: string;
    resultingStock: number;
    note: string | null;
    createdAt: Date;
    actorName: string | null;
  }>;
}

function toImage(image: { id: string; storageKey: string; alt: string; sortOrder: number }) {
  return {
    id: image.id,
    src: mediaUrlForKey(image.storageKey),
    alt: image.alt,
    sortOrder: image.sortOrder,
  };
}

export async function listVendorProducts(
  vendorId: string,
  shelf: StudioProductShelf = "all",
): Promise<StudioProductSummary[]> {
  await connection();

  const products = await getDatabase().product.findMany({
    where: { vendorId, ...productShelfWhere(shelf) },
    select: {
      id: true,
      name: true,
      slug: true,
      status: true,
      sku: true,
      price: true,
      currency: true,
      stock: true,
      featured: true,
      updatedAt: true,
      category: { select: { name: true } },
      images: {
        where: { status: "APPROVED" },
        orderBy: { sortOrder: "asc" },
        take: 1,
        select: { id: true, storageKey: true, alt: true, sortOrder: true },
      },
    },
    orderBy: [{ updatedAt: "desc" }, { name: "asc" }],
    take: 200,
  });

  return products.map((product) => ({
    id: product.id,
    name: product.name,
    slug: product.slug,
    status: product.status,
    sku: product.sku,
    priceCents: decimalToCents(product.price),
    currency: product.currency,
    stock: product.stock,
    featured: product.featured,
    updatedAt: product.updatedAt,
    categoryName: product.category.name,
    image: product.images[0] ? toImage(product.images[0]) : null,
  }));
}

export async function getVendorProduct(
  vendorId: string,
  productId: string,
): Promise<StudioProductDetail | null> {
  await connection();

  const product = await getDatabase().product.findFirst({
    where: { id: productId, vendorId },
    include: {
      category: { select: { name: true } },
      images: { orderBy: { sortOrder: "asc" } },
      inventoryMovements: {
        orderBy: { createdAt: "desc" },
        take: 20,
        include: { actor: { select: { name: true } } },
      },
    },
  });

  if (!product) {
    return null;
  }

  const cover = product.images.find((image) => image.status === "APPROVED");

  return {
    id: product.id,
    name: product.name,
    slug: product.slug,
    status: product.status,
    sku: product.sku,
    priceCents: decimalToCents(product.price),
    compareAtPriceCents: product.compareAtPrice ? decimalToCents(product.compareAtPrice) : null,
    currency: product.currency,
    stock: product.stock,
    featured: product.featured,
    updatedAt: product.updatedAt,
    categoryId: product.categoryId,
    categoryName: product.category.name,
    image: cover ? toImage(cover) : null,
    summary: product.summary,
    description: product.description,
    makerNote: product.makerNote,
    materials: product.materials,
    dimensions: product.dimensions,
    care: product.care,
    reviewNote: product.reviewNote,
    images: product.images.map(toImage),
    movements: product.inventoryMovements.map((movement) => ({
      id: movement.id,
      delta: movement.delta,
      reason: movement.reason,
      resultingStock: movement.resultingStock,
      note: movement.note,
      createdAt: movement.createdAt,
      actorName: movement.actor?.name ?? null,
    })),
  };
}

export async function listStudioCategoryOptions(): Promise<Array<{ id: string; name: string }>> {
  await connection();

  return getDatabase().category.findMany({
    where: { status: "ACTIVE" },
    select: { id: true, name: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
}

export interface StudioProductStats {
  total: number;
  published: number;
  pendingReview: number;
  drafts: number;
  lowStock: number;
  outOfStock: number;
}

/** Both stock figures count the whole shop, because unsellable stock matters before a buyer sees it. */
export async function getStudioProductStats(vendorId: string): Promise<StudioProductStats> {
  await connection();

  const [grouped, lowStock, outOfStock] = await Promise.all([
    getDatabase().product.groupBy({
      by: ["status"],
      where: { vendorId },
      _count: { _all: true },
    }),
    getDatabase().product.count({
      where: { vendorId, stock: { gt: 0, lte: LOW_STOCK_THRESHOLD } },
    }),
    getDatabase().product.count({ where: { vendorId, stock: { lte: 0 } } }),
  ]);

  const counts = new Map(grouped.map((entry) => [entry.status, entry._count._all]));

  return {
    total: grouped.reduce((total, entry) => total + entry._count._all, 0),
    published: counts.get("PUBLISHED") ?? 0,
    pendingReview: counts.get("PENDING_REVIEW") ?? 0,
    drafts: counts.get("DRAFT") ?? 0,
    lowStock,
    outOfStock,
  };
}
