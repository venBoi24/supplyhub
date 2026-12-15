import type { LucideIcon } from "lucide-react";
import Link from "next/link";

import { getServerI18n } from "@/i18n/server";
import { cn } from "@/lib/utils/cn";

/** One cell of the strip: a number, the thing it counts, and where clicking it takes you. */
export interface StudioDeskCell {
  key: string;
  labelKey: string;
  count: number;
  href: string;
  icon: LucideIcon;
  /**
   * A cell is loud only when the number inside it is work. `attention` cells go amber with a non-zero
   * count and quiet at zero; `problem` cells go red the same way; `counted` cells stay plain ink.
   */
  tone: "counted" | "attention" | "problem" | "good";
}

const TONE_DOT = {
  counted: "bg-border-strong",
  attention: "bg-clay",
  problem: "bg-danger",
  good: "bg-success",
} as const;

/**
 * The seller's day in one row: what arrived, what is waiting to be collected, what is on the road, what
 * is finished, and what went wrong.
 *
 * One panel with hairline divisions rather than five separate cards, because these figures are one
 * question — "where is my stock right now?" — and five cards would read as five unrelated widgets. Each
 * cell is a link to the exact filtered list behind its own number, so the count and the destination are
 * the same query.
 */
export async function StudioDeskStrip({ cells }: { cells: readonly StudioDeskCell[] }) {
  const { t, formatNumber } = await getServerI18n();

  return (
    <section
      aria-labelledby="studio-desk-heading"
      className="overflow-hidden rounded-xl border border-border bg-surface"
    >
      <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-2.5">
        <h2 id="studio-desk-heading" className="eyebrow text-muted-foreground">
          {t("studio.desk.eyebrow")}
        </h2>
        <Link
          href="/vendor/deliveries"
          className="rounded-sm text-xs font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          {t("studio.desk.deliveriesLink")}
        </Link>
      </header>

      {/* `gap-px` on a border-coloured background is what draws the hairlines: the cells themselves are
          opaque, so the grid gap shows through as a rule at any column count, with no per-edge classes
          to get wrong when the layout reflows from two columns to five. */}
      <ul className="grid grid-cols-2 gap-px bg-border sm:grid-cols-3 lg:grid-cols-5">
        {cells.map((cell) => {
          const Icon = cell.icon;
          const active = cell.count > 0 && cell.tone !== "counted";
          const dot =
            cell.tone === "problem" && active
              ? TONE_DOT.problem
              : cell.tone === "good" && active
                ? TONE_DOT.good
                : active
                  ? TONE_DOT.attention
                  : TONE_DOT.counted;

          return (
            <li key={cell.key} className="bg-surface">
              <Link
                href={cell.href}
                className="flex min-h-[6.25rem] flex-col gap-1 p-4 transition-colors hover:bg-surface-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
              >
                <span className="flex items-center gap-1.5 text-muted-foreground">
                  <Icon className="size-3.5" aria-hidden="true" />
                  <span aria-hidden="true" className={cn("size-1.5 rounded-full", dot)} />
                </span>
                <span
                  className={cn(
                    "mt-auto font-display text-[1.75rem] leading-none font-semibold tracking-[-0.035em] tabular-nums",
                    cell.tone === "problem" && active && "text-danger",
                  )}
                >
                  {formatNumber(cell.count)}
                </span>
                <span className="text-[0.6875rem] leading-4 font-medium text-muted-foreground">
                  {t(cell.labelKey)}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
