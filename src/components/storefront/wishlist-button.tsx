"use client";

import { Heart } from "lucide-react";

import { useT } from "@/i18n/client";
import { cn } from "@/lib/utils/cn";
import { useWishlist, type SavedItem } from "@/features/wishlist/store";

export function WishlistButton({ item, className }: { item: SavedItem; className?: string }) {
  const { isSaved, toggle } = useWishlist();
  const t = useT();
  const saved = isSaved(item.slug);

  return (
    <button
      type="button"
      aria-pressed={saved}
      aria-label={
        saved
          ? t("product.removeNamedFromWishlist", { name: item.name })
          : t("product.saveNamedToWishlist", { name: item.name })
      }
      title={saved ? t("product.savedWatching") : t("product.saveWatchPrice")}
      onClick={() => toggle(item)}
      className={cn(
        "pointer-events-auto grid size-9 place-items-center rounded-full border border-border bg-surface/90 text-muted-foreground shadow-sm backdrop-blur transition hover:scale-105 hover:text-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        saved && "border-accent/40 text-accent",
        className,
      )}
    >
      <Heart className={cn("size-4 transition", saved && "fill-accent")} aria-hidden="true" />
    </button>
  );
}
