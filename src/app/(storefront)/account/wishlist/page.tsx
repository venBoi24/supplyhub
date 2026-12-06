import type { Metadata } from "next";

import { WishlistBoard } from "@/components/account/wishlist-board";
import { getServerI18n } from "@/i18n/server";
import { requireActor } from "@/server/auth/guards";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("account.wishlist.metaTitle"),
    description: t("account.wishlist.metaDescription"),
    robots: { index: false, follow: false },
  };
}

export default async function AccountWishlistPage() {
  const [{ t }] = await Promise.all([getServerI18n(), requireActor("/account/wishlist")]);

  return (
    <div>
      <header className="border-b border-border pb-6">
        <p className="eyebrow text-muted-foreground">{t("account.wishlist.eyebrow")}</p>
        <h1 className="mt-3 font-display text-2xl leading-none font-medium tracking-[-0.04em] sm:text-3xl">
          {t("account.wishlist.title")}
        </h1>
        <p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground">
          {t("account.wishlist.intro")}
        </p>
      </header>

      <div className="mt-6">
        <WishlistBoard />
      </div>
    </div>
  );
}

export const instant = false;
