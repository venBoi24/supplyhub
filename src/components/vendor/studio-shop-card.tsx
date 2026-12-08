import { Layers, MapPinned, Package, Settings2, Store } from "lucide-react";
import Link from "next/link";

import { StudioPanel } from "@/components/vendor/studio-panel";
import { VendorStatusBadge } from "@/components/vendors/vendor-status-badge";
import type { VendorStatus, VendorVerificationStatus } from "@/generated/prisma/enums";
import { getServerI18n } from "@/i18n/server";

const VERIFICATION: Record<VendorVerificationStatus, { labelKey: string; tone: string }> = {
  APPROVED: {
    labelKey: "studio.status.documentsApproved",
    tone: "border-success/25 bg-success/10 text-success",
  },
  // The state a fresh vendor row carries: the seller has not been asked for anything yet, so the
  // chip is deliberately quieter than `PENDING`, which now only means a legacy row.
  NOT_SUBMITTED: {
    labelKey: "studio.status.documentsNotSubmitted",
    tone: "border-border bg-surface-muted text-muted-foreground",
  },
  PENDING: {
    labelKey: "studio.status.documentsPending",
    tone: "border-border bg-surface-muted text-muted-foreground",
  },
  SUBMITTED: {
    labelKey: "studio.status.documentsSubmitted",
    tone: "border-warning/30 bg-warning/10 text-warning",
  },
  // The pack is with the review team. Same colour family as the legacy `SUBMITTED` label so a
  // queue that predates the explicit state still reads the same way on screen.
  PENDING_REVIEW: {
    labelKey: "studio.status.documentsPendingReview",
    tone: "border-warning/30 bg-warning/10 text-warning",
  },
  // Not a rejection: an administrator named specific captures and the seller can fix them.
  RESUBMISSION_REQUIRED: {
    labelKey: "studio.status.documentsResubmissionRequired",
    tone: "border-clay/40 bg-clay-soft text-clay",
  },
  REJECTED: {
    labelKey: "studio.status.documentsRejected",
    tone: "border-danger/25 bg-danger/10 text-danger",
  },
};

/**
 * Where the shop itself stands: the public identity a buyer sees, plus the two gates that decide
 * whether it can trade.
 *
 * Nothing here is invented. `location` is the storefront's display string, the slug is only linked
 * when the shop is approved enough to have a public page, and the verification line is the document
 * status an administrator set. A shop with no location saved says so instead of showing a blank row.
 */
export async function StudioShopCard({
  name,
  monogram,
  slug,
  status,
  verificationStatus,
  location,
  discipline,
  publishedListings,
}: {
  name: string;
  monogram: string;
  slug: string | null;
  status: VendorStatus;
  verificationStatus: VendorVerificationStatus;
  location: string | null;
  discipline: string | null;
  publishedListings: number;
}) {
  const { t } = await getServerI18n();
  const hasPublicPage = status === "APPROVED" && Boolean(slug);

  return (
    <StudioPanel
      id="studio-shop-heading"
      eyebrow={t("studio.shopStatus")}
      title={t("studio.shopStatusTitle")}
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="grid size-11 shrink-0 place-items-center rounded-lg bg-primary font-display text-sm font-semibold text-primary-foreground"
        >
          {monogram}
        </span>
        <div className="min-w-0">
          <p className="truncate font-display text-[0.95rem] leading-5 font-semibold tracking-[-0.02em]">
            {name}
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-1.5">
            <VendorStatusBadge
              status={status}
              className="rounded-full font-sans text-[0.625rem] font-medium tracking-normal normal-case"
            />
            <span
              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[0.625rem] font-medium ${VERIFICATION[verificationStatus].tone}`}
            >
              {t(VERIFICATION[verificationStatus].labelKey)}
            </span>
          </p>
        </div>
      </div>

      <dl className="mt-4 space-y-2.5 border-t border-border pt-4 text-xs">
        <div className="flex items-start gap-2.5">
          <dt className="flex min-w-0 flex-1 items-start gap-2 text-muted-foreground">
            <MapPinned aria-hidden="true" className="mt-px size-3.5 shrink-0" />
            <span className="shrink-0">{t("studio.shopLocation")}</span>
          </dt>
          <dd className="min-w-0 flex-1 text-right leading-5">
            {location ? (
              <span className="line-clamp-2">{location}</span>
            ) : (
              <span className="text-muted-foreground">{t("studio.shopLocationMissing")}</span>
            )}
          </dd>
        </div>

        {discipline ? (
          <div className="flex items-start gap-2.5">
            <dt className="flex min-w-0 flex-1 items-start gap-2 text-muted-foreground">
              <Layers aria-hidden="true" className="mt-px size-3.5 shrink-0" />
              <span className="shrink-0">{t("studio.shopDiscipline")}</span>
            </dt>
            <dd className="min-w-0 flex-1 text-right leading-5">{discipline}</dd>
          </div>
        ) : null}

        <div className="flex items-start gap-2.5">
          <dt className="flex min-w-0 flex-1 items-start gap-2 text-muted-foreground">
            <Package aria-hidden="true" className="mt-px size-3.5 shrink-0" />
            <span className="shrink-0">{t("studio.shopListings")}</span>
          </dt>
          <dd className="min-w-0 flex-1 text-right leading-5 tabular-nums">
            {t("studio.shopListingsValue", { count: publishedListings })}
          </dd>
        </div>
      </dl>

      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-4">
        {hasPublicPage ? (
          <Link
            href={`/vendors/${slug}`}
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border bg-surface px-3 text-[0.8125rem] font-medium transition-colors hover:border-border-strong hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none"
          >
            <Store aria-hidden="true" className="size-3.5" />
            {t("studio.viewStorefront")}
          </Link>
        ) : null}
        <Link
          href="/vendor/settings"
          className="inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-[0.8125rem] font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none"
        >
          <Settings2 aria-hidden="true" className="size-3.5" />
          {t("studio.editShop")}
        </Link>
      </div>
    </StudioPanel>
  );
}
