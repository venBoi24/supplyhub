import type { LucideIcon } from "lucide-react";
import Link from "next/link";

/**
 * The dashboard's number tiles. Shared by the server-rendered tiles and the ones that
 * read from the device, so both look and behave the same.
 *
 * The tile is the seller studio's KPI tile: a quiet eyebrow label, one display figure, and a
 * hairline panel that lifts on hover. A tile whose source failed shows a dash rather than a
 * zero — "0 orders" and "we could not read your orders" are different answers, and only one of
 * them is true.
 */
export function StatTile({
  href,
  icon: Icon,
  label,
  value,
  unavailableLabel,
}: {
  href: string;
  icon: LucideIcon;
  label: string;
  value: number | null;
  unavailableLabel?: string;
}) {
  const unavailable = value === null;

  return (
    <Link
      href={href}
      className="flex h-full min-w-0 flex-col rounded-xl border border-border bg-surface p-4 transition-colors hover:border-border-strong hover:bg-surface-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
        <p className="eyebrow min-w-0 break-words text-muted-foreground">{label}</p>
        <Icon className="size-4 shrink-0 text-accent" aria-hidden="true" />
      </div>
      <p className="mt-2.5 font-display text-[1.6rem] leading-none font-semibold tracking-[-0.035em] tabular-nums sm:text-[1.75rem]">
        {unavailable ? (
          <>
            <span aria-hidden="true">—</span>
            {unavailableLabel ? <span className="sr-only">{unavailableLabel}</span> : null}
          </>
        ) : (
          value
        )}
      </p>
    </Link>
  );
}
