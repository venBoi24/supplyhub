import type { LucideIcon } from "lucide-react";
import Link from "next/link";

/**
 * The dashboard's number tiles. Shared by the server-rendered tiles and the ones that
 * read from the device, so both look and behave the same.
 *
 * A tile whose source failed shows a dash rather than a zero: "0 orders" and "we could
 * not read your orders" are different answers, and only one of them is true.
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
    <div className="rounded-xl border border-border bg-surface transition-colors hover:border-border-strong">
      <Link
        href={href}
        className="flex h-full flex-col gap-3 p-4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
      >
        <dt className="flex items-center gap-2 text-xs text-muted-foreground">
          <Icon className="size-3.5 text-accent" aria-hidden="true" />
          {label}
        </dt>
        <dd className="font-display text-2xl leading-none font-semibold tracking-[-0.03em] tabular-nums">
          {unavailable ? (
            <>
              <span aria-hidden="true">—</span>
              {unavailableLabel ? <span className="sr-only">{unavailableLabel}</span> : null}
            </>
          ) : (
            value
          )}
        </dd>
      </Link>
    </div>
  );
}
