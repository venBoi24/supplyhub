"use client";

import { Heart } from "lucide-react";
import Link from "next/link";

import { StatTile } from "@/components/account/stat-tile";
import { useWishlist } from "@/features/wishlist/store";
import { useT } from "@/i18n/client";

/**
 * The saved-items summary. The wishlist lives on the device rather than on the account, so
 * the count is read in the browser: the server renders the empty snapshot and the real
 * list arrives a tick later, exactly as the wishlist board itself behaves.
 */
export function WishlistSummary() {
  const { state } = useWishlist();
  const t = useT();
  const count = state.wishlist.length;

  if (count === 0) {
    return (
      <div className="space-y-3">
        <p className="text-sm leading-6 text-muted-foreground">{t("account.wishlistEmpty")}</p>
        <Link
          href="/products"
          className="inline-flex text-sm font-medium text-accent underline-offset-4 transition-colors hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none"
        >
          {t("common.browseCatalog")}
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">
        {count === 1 ? t("account.wishlist.countOne") : t("account.wishlist.countMany", { count })}
      </p>
      <p className="text-xs leading-5 text-muted-foreground">{t("account.wishlist.deviceNote")}</p>
      <Link
        href="/account/wishlist"
        className="inline-flex text-sm font-medium text-accent underline-offset-4 transition-colors hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none"
      >
        {t("account.wishlist.title")}
      </Link>
    </div>
  );
}

/** The saved-items tile, counted from the device rather than from the database. */
export function WishlistStatTile() {
  const { state } = useWishlist();
  const t = useT();

  return (
    <StatTile
      href="/account/wishlist"
      icon={Heart}
      label={t("account.statWishlist")}
      value={state.wishlist.length}
    />
  );
}
