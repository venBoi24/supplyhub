import type { Metadata } from "next";

import { AccountPageHead } from "@/components/account/account-page-head";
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
      <AccountPageHead
        title={t("account.wishlist.title")}
        description={t("account.wishlist.intro")}
      />

      <div>
        <WishlistBoard />
      </div>
    </div>
  );
}

export const instant = false;
