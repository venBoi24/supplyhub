import {
  BadgeCheck,
  ClipboardList,
  FileEdit,
  Hourglass,
  Package,
  ShieldQuestion,
} from "lucide-react";
import Link from "next/link";

import type { LucideIcon } from "lucide-react";

import { StudioPanel } from "@/components/vendor/studio-panel";
import { getServerI18n } from "@/i18n/server";

interface StudioActionRow {
  key: string;
  icon: LucideIcon;
  tone: string;
  label: string;
  /** `null` for a status row with no count to show, such as documents awaiting review. */
  count: number | null;
  hint: string;
  href: string;
}

/**
 * The things a seller still has to do, highest value first.
 *
 * Every row is a real database count for this vendor: orders paid and not yet delivered, listings
 * waiting on an administrator, published stock at or below the low-stock threshold, and drafts that
 * were never submitted. Rows with a zero count are dropped, so a healthy shop sees one quiet line
 * instead of four greyed-out zeros.
 *
 * The count is plain text rather than a badge. The number is the row's value; a chip around it reads
 * as decoration on the first row and as an alarm on the last.
 */
export async function StudioActionQueue({
  openOrders,
  pendingReview,
  lowStock,
  drafts,
  profileIncomplete,
}: {
  openOrders: number;
  pendingReview: number;
  lowStock: number;
  drafts: number;
  profileIncomplete: boolean;
}) {
  const { t } = await getServerI18n();

  const rows: StudioActionRow[] = [
    {
      key: "orders",
      icon: ClipboardList,
      tone: "bg-accent-soft text-accent",
      label: t("studio.actionOrders"),
      count: openOrders,
      hint: t("studio.actionOrdersHint"),
      href: "/vendor/orders",
    },
    {
      key: "review",
      icon: Hourglass,
      tone: "bg-clay-soft text-clay",
      label: t("studio.actionReview"),
      count: pendingReview,
      hint: t("studio.actionReviewHint"),
      href: "/vendor/products",
    },
    {
      key: "stock",
      icon: Package,
      tone: "bg-sky text-sky-ink",
      label: t("studio.actionStock"),
      count: lowStock,
      hint: t("studio.actionStockHint"),
      href: "/vendor/products",
    },
    {
      key: "drafts",
      icon: FileEdit,
      tone: "bg-surface-muted text-muted-foreground",
      label: t("studio.actionDrafts"),
      count: drafts,
      hint: t("studio.actionDraftsHint"),
      href: "/vendor/products",
    },
  ].filter((row) => (row.count ?? 0) > 0);

  if (profileIncomplete) {
    rows.push({
      key: "profile",
      icon: ShieldQuestion,
      tone: "bg-warning/10 text-warning",
      label: t("studio.actionProfile"),
      count: null,
      hint: t("studio.actionProfileHint"),
      href: "/vendor/settings",
    });
  }

  if (!rows.length) {
    return (
      <StudioPanel
        id="studio-actions-heading"
        eyebrow={t("studio.actionQueued")}
        title={t("studio.needsAttention")}
      >
        <div className="flex items-start gap-3 rounded-lg border border-border bg-surface-muted/40 px-3 py-4">
          <span
            aria-hidden="true"
            className="grid size-8 shrink-0 place-items-center rounded-lg bg-sage-soft text-sage"
          >
            <BadgeCheck className="size-4" />
          </span>
          <div className="min-w-0">
            <p className="text-[0.8125rem] leading-5 font-medium">{t("studio.actionAllClear")}</p>
            <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
              {t("studio.actionAllClearHint")}
            </p>
          </div>
        </div>
      </StudioPanel>
    );
  }

  return (
    <StudioPanel
      id="studio-actions-heading"
      eyebrow={t("studio.actionQueued")}
      title={t("studio.needsAttention")}
      bodyClassName="px-2 py-1.5"
    >
      <ul className="min-w-0">
        {rows.map((row) => {
          const Icon = row.icon;

          return (
            <li key={row.key} className="border-b border-border last:border-b-0">
              <Link
                href={row.href}
                className="flex items-center gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-surface-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none"
              >
                <span
                  aria-hidden="true"
                  className={`grid size-8 shrink-0 place-items-center rounded-lg ${row.tone}`}
                >
                  <Icon className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[0.8125rem] leading-5 font-medium">{row.label}</span>
                  <span className="mt-0.5 line-clamp-2 block text-xs leading-5 text-muted-foreground">
                    {row.hint}
                  </span>
                </span>
                {row.count === null ? (
                  <span
                    aria-hidden="true"
                    className="inline-flex h-6 shrink-0 items-center rounded-full bg-warning/10 px-2 text-[0.625rem] font-medium text-warning"
                  >
                    {t("studio.actionNeedsLook")}
                  </span>
                ) : (
                  <span className="shrink-0 font-display text-[0.95rem] leading-6 font-semibold tabular-nums">
                    {row.count}
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </StudioPanel>
  );
}
