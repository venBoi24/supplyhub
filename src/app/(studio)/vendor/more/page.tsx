import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, ExternalLink, LogOut, Store } from "lucide-react";
import { Suspense } from "react";

import { StudioPageHead } from "@/components/vendor/studio-page-head";
import { studioOverflowTabs } from "@/components/vendor/studio-tabs";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { getVendorForOwner } from "@/features/vendors/queries";
import { requireVendorStudioRead } from "@/server/auth/guards";
import { getServerI18n } from "@/i18n/server";
import { Skeleton } from "@/components/ui/skeleton";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("studio.more"),
    robots: { index: false, follow: false },
  };
}

export default function StudioMorePage() {
  return (
    <Suspense fallback={<MoreSkeleton />}>
      <MoreContent />
    </Suspense>
  );
}

/**
 * The overflow cell of the seller bottom bar. Anything that is not Home, Products, Orders or
 * Settings lives here, so the bar stays readable at 320px instead of shrinking eight labels
 * until they overlap.
 */
async function MoreContent() {
  const [{ t }, { actor }] = await Promise.all([
    getServerI18n(),
    requireVendorStudioRead("/vendor/more"),
  ]);
  const vendor = await getVendorForOwner(actor.id);

  return (
    <>
      <StudioPageHead
        title={t("studio.more")}
        description={t("studio.moreIntro", { shop: vendor?.name ?? "" })}
      />

      <section className="max-w-2xl overflow-hidden rounded-xl border border-border bg-surface">
        <ul>
          {studioOverflowTabs.map((tab) => (
            <li key={tab.href} className="border-b border-border last:border-b-0">
              <Link
                href={tab.href}
                className="flex items-center gap-3 px-5 py-4 transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
              >
                <span
                  aria-hidden="true"
                  className="grid size-9 shrink-0 place-items-center rounded-md bg-surface-muted text-muted-foreground"
                >
                  <tab.icon className="size-4" />
                </span>
                <span className="min-w-0 flex-1 truncate text-sm font-medium">
                  {t(tab.labelKey)}
                </span>
                <ChevronRight
                  className="size-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
              </Link>
            </li>
          ))}

          {vendor?.slug ? (
            <li className="border-b border-border">
              <Link
                href={`/vendors/${vendor.slug}`}
                className="flex items-center gap-3 px-5 py-4 transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
              >
                <span
                  aria-hidden="true"
                  className="grid size-9 shrink-0 place-items-center rounded-md bg-accent-soft text-accent"
                >
                  <Store className="size-4" />
                </span>
                <span className="min-w-0 flex-1 truncate text-sm font-medium">
                  {t("studio.viewStorefront")}
                </span>
                <ExternalLink
                  className="size-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
              </Link>
            </li>
          ) : null}
        </ul>
      </section>

      <SignOutButton
        label={t("account.signOut")}
        pendingLabel={t("account.signingOut")}
        variant="ghost"
        formClassName="mt-4 max-w-2xl"
        icon={
          <span
            aria-hidden="true"
            className="grid size-9 shrink-0 place-items-center rounded-md bg-danger/10"
          >
            <LogOut className="size-4" />
          </span>
        }
        className="flex w-full items-center gap-3 rounded-xl border border-border bg-surface px-5 py-4 text-sm font-medium text-danger transition-colors hover:bg-danger/5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
      />
    </>
  );
}

async function MoreSkeleton() {
  const { t } = await getServerI18n();

  return (
    <div role="status" aria-label={t("common.loading")}>
      <Skeleton className="h-7 w-32" />
      <Skeleton className="mt-5 h-52 w-full max-w-2xl rounded-xl" />
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
