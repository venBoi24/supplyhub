"use client";

import { Heart, Trash2 } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { formatMoney } from "@/features/catalog/money";
import { useWishlist } from "@/features/wishlist/store";
import { useI18n } from "@/i18n/client";

/**
 * Saved items live in this browser's device storage, so this board is the one account surface
 * that has to render from the client. Nothing here is stored on the account yet; the copy says
 * so instead of implying server-side persistence.
 */
export function WishlistBoard() {
  const { t, locale } = useI18n();
  const { state, toggle } = useWishlist();
  const saved = state.wishlist
    .map((slug) => state.watch[slug])
    .filter((item): item is NonNullable<typeof item> => Boolean(item));

  if (saved.length === 0) {
    return (
      <EmptyState
        icon={<Heart className="size-5" aria-hidden="true" />}
        title={t("account.wishlist.emptyTitle")}
        description={t("account.wishlist.emptyBody")}
      >
        <Button asChild>
          <Link href="/products">{t("common.browseCatalog")}</Link>
        </Button>
        <Button asChild variant="secondary">
          <Link href="/categories">{t("account.wishlist.browseCategories")}</Link>
        </Button>
      </EmptyState>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {saved.length === 1
            ? t("account.wishlist.countOne")
            : t("account.wishlist.countMany", { count: saved.length })}
        </p>
        <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <Heart className="size-3.5" aria-hidden="true" />
          {t("account.wishlist.deviceNote")}
        </p>
      </div>

      <ul className="grid gap-3 sm:grid-cols-2">
        {saved.map((item) => (
          <li key={item.slug} className="flex gap-3 rounded-xl border border-border bg-surface p-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={item.image}
              alt=""
              loading="lazy"
              className="size-20 shrink-0 rounded-lg border border-border bg-surface-muted object-cover"
            />
            <div className="min-w-0 flex-1">
              <Link
                href={`/products/${item.slug}`}
                className="block truncate text-sm font-medium transition-colors hover:text-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                {item.name}
              </Link>
              <p className="mt-1 text-sm text-muted-foreground tabular-nums">
                {formatMoney(item.priceCents, item.currency, locale)}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button asChild variant="secondary" size="sm">
                  <Link href={`/products/${item.slug}`}>{t("account.wishlist.viewProduct")}</Link>
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => toggle(item)}
                  aria-label={t("account.wishlist.remove", { name: item.name })}
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                  {t("account.wishlist.removeShort")}
                </Button>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
