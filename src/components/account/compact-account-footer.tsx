import Link from "next/link";

import { PageShell } from "@/components/storefront/page-shell";
import { getServerI18n } from "@/i18n/server";

/**
 * Slim footer for account pages. The storefront mega-footer is suppressed by
 * the account layout so account screens end on a quiet note.
 */
export async function CompactAccountFooter() {
  const { t } = await getServerI18n();
  const links = [
    { href: "/", labelKey: "bottomNav.home" },
    { href: "/products", labelKey: "bottomNav.shop" },
    { href: "/vendors", labelKey: "bottomNav.studios" },
    { href: "/cart", labelKey: "bottomNav.cart" },
    { href: "/legal", labelKey: "footer.legal" },
  ] as const;

  return (
    <footer className="mt-14 border-t border-border py-8">
      <PageShell className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-muted-foreground">{t("footer.copyright")}</p>
        <nav aria-label={t("account.menu")} className="flex flex-wrap items-center gap-x-5 gap-y-2">
          {links.map(({ href, labelKey }) => (
            <Link
              key={href}
              href={href}
              className="rounded-sm text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
            >
              {t(labelKey)}
            </Link>
          ))}
        </nav>
      </PageShell>
    </footer>
  );
}
