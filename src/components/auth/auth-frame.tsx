"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { Wordmark } from "@/components/storefront/wordmark";
import { useI18n } from "@/i18n/client";
import { LanguageSwitcher } from "@/i18n/language-switcher";

export interface AuthFrameProps {
  children: ReactNode;
  registry: ReactNode;
  /** Brand destination: `/account` for someone already signed in, the landing page for guests. */
  homeHref?: string;
}

export function AuthFrame({ children, registry, homeHref = "/" }: AuthFrameProps) {
  const { t } = useI18n();

  return (
    <div className="grid min-h-dvh lg:grid-cols-[0.9fr_1.1fr]">
      <aside className="relative hidden overflow-hidden bg-primary px-10 py-12 text-primary-foreground lg:flex lg:flex-col lg:justify-between">
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[radial-gradient(circle_at_18%_12%,rgb(255_255_255/0.08),transparent_38%),radial-gradient(circle_at_82%_88%,rgb(161_74_43/0.28),transparent_45%)]"
        />

        <Link
          href={homeHref}
          aria-label={t("nav.homeAria")}
          className="relative inline-flex w-fit rounded-sm focus-visible:ring-2 focus-visible:ring-primary-foreground focus-visible:ring-offset-4 focus-visible:ring-offset-primary focus-visible:outline-none"
        >
          <Wordmark />
        </Link>

        <div className="relative max-w-md">
          <p className="eyebrow text-primary-foreground/60">{t("auth.registry")}</p>
          <p className="mt-5 font-display text-4xl leading-[1.02] font-medium tracking-[-0.04em] text-balance">
            {t("auth.registryHeadline")}
          </p>
          <p className="mt-5 max-w-sm text-sm leading-6 text-primary-foreground/70">
            {t("auth.registryBody")}
          </p>
        </div>

        <div className="relative space-y-3">
          <p className="eyebrow text-primary-foreground/50">{t("auth.onRegistry")}</p>
          {registry}
        </div>
      </aside>

      {/* No marketplace bottom bar here: a fixed bar over a form the shopper is typing into is the one
          place it gets in the way, and with the keyboard up it can cover the field in focus. The frame
          carries its own brand, language switcher and "Back to shop" link, so nothing is lost, and with
          no bar there is no clearance to reserve. */}
      <div className="flex min-h-dvh flex-col">
        <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-5 sm:gap-4 sm:px-8">
          <Link
            href={homeHref}
            aria-label={t("nav.homeAria")}
            className="rounded-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background focus-visible:outline-none lg:hidden"
          >
            <Wordmark compact iconOnly />
          </Link>
          <span className="hidden lg:block" aria-hidden="true" />
          <div className="flex flex-wrap items-center justify-end gap-3">
            <LanguageSwitcher compact />
            <Link
              href="/"
              className="rounded-sm text-sm font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
            >
              {t("auth.backToShop")}
            </Link>
          </div>
        </header>

        <main
          id="main"
          className="mobile-fields flex flex-1 items-center justify-center px-4 py-10 sm:px-8"
        >
          <div className="w-full max-w-md">{children}</div>
        </main>

        <footer className="px-4 pb-8 text-center text-xs text-muted-foreground sm:px-8">
          {t("auth.sessionNote")}
        </footer>
      </div>
    </div>
  );
}
