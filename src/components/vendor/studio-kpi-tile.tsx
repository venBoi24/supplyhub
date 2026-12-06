import Link from "next/link";

import { barHeightPercent } from "@/features/vendors/overview";

export interface StudioKpiDelta {
  /** `percentChange` result: `null` means the baseline window had nothing to compare against. */
  readonly percent: number | null;
  readonly valueLabel: string;
  readonly upLabel: string;
  readonly downLabel: string;
  readonly flatLabel: string;
  readonly newLabel: string;
  readonly compareLabel: string;
}

export interface StudioKpiMeta {
  readonly label: string;
  readonly value: string;
}

export interface StudioKpiTileProps {
  readonly label: string;
  readonly value: string;
  readonly note?: string;
  readonly delta?: StudioKpiDelta;
  /** Series for the mini trend strip; the newest entry is emphasised. */
  readonly spark?: readonly number[];
  readonly sparkAriaLabel?: string;
  /**
   * Secondary figures for the same metric, pinned to the bottom edge of the tile. Tiles that carry a
   * sparkline sit them under the chart; tiles with no time series use them to fill the same band, so
   * a four-across row stays level without inventing a graph that does not exist.
   */
  readonly meta?: readonly StudioKpiMeta[];
  readonly href?: string;
}

const GLYPH = { up: "▲", down: "▼", flat: "–" } as const;

function DeltaChip({ delta }: { delta: StudioKpiDelta }) {
  if (delta.percent === null) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-sky px-2 py-0.5 text-[0.625rem] font-medium text-sky-ink">
        <span aria-hidden="true">{GLYPH.up}</span>
        {delta.newLabel}
      </span>
    );
  }

  if (delta.percent === 0) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-surface-muted px-2 py-0.5 text-[0.625rem] font-medium text-muted-foreground">
        <span aria-hidden="true">{GLYPH.flat}</span>
        {delta.flatLabel}
      </span>
    );
  }

  const rising = delta.percent > 0;

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.625rem] font-medium ${
        rising ? "bg-success/10 text-success" : "bg-danger/10 text-danger"
      }`}
    >
      <span aria-hidden="true">{rising ? GLYPH.up : GLYPH.down}</span>
      <span className="tabular-nums">{delta.valueLabel}</span>
      <span className="sr-only">{rising ? delta.upLabel : delta.downLabel}</span>
    </span>
  );
}

function Sparkline({ values, ariaLabel }: { values: readonly number[]; ariaLabel: string }) {
  const max = Math.max(...values, 0);

  return (
    <div role="img" aria-label={ariaLabel} className="mt-3 flex h-7 items-end gap-[2px]">
      {values.map((value, index) => (
        <span
          key={index}
          className={`min-w-[2px] flex-1 rounded-[2px] ${
            value <= 0 ? "bg-border" : index === values.length - 1 ? "bg-accent" : "bg-accent/30"
          }`}
          style={{ height: `${barHeightPercent(value, max, value <= 0 ? 8 : 18)}%` }}
        />
      ))}
    </div>
  );
}

/**
 * One headline number for the window. The tile is a link when the metric has a home page, so a
 * seller can drill from the figure into the list that produced it.
 */
export function StudioKpiTile({
  label,
  value,
  note,
  delta,
  spark,
  sparkAriaLabel,
  meta,
  href,
}: StudioKpiTileProps) {
  const body = (
    <>
      {/* A translated label is longer than the English one the tile was sized around, and the
          delta chip would squeeze it past its own box: at 390px "Mauzo" needed 43px in 35px. The
          chip drops to a second line only when the row genuinely cannot hold both. */}
      <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
        <p className="eyebrow min-w-0 break-words text-muted-foreground">{label}</p>
        {delta ? <DeltaChip delta={delta} /> : null}
      </div>
      <p className="mt-2.5 font-display text-[1.6rem] leading-none font-semibold tracking-[-0.035em] tabular-nums sm:text-[1.75rem]">
        {value}
      </p>
      {note ? (
        <p className="mt-1.5 text-[0.6875rem] leading-4 text-muted-foreground">{note}</p>
      ) : null}
      {delta ? (
        <p className="mt-1 text-[0.625rem] leading-4 text-muted-foreground">{delta.compareLabel}</p>
      ) : null}
      {spark && spark.length > 1 ? (
        <Sparkline values={spark} ariaLabel={sparkAriaLabel ?? label} />
      ) : null}
      {meta && meta.length > 0 ? (
        <div className="mt-auto pt-3">
          <dl className="flex flex-wrap gap-x-4 gap-y-1 border-t border-border/70 pt-2.5">
            {meta.map((item) => (
              <div key={item.label} className="min-w-0">
                <dt className="text-[0.5625rem] leading-4 text-muted-foreground">{item.label}</dt>
                <dd className="font-display text-[0.8125rem] leading-5 font-semibold tabular-nums">
                  {item.value}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ) : null}
    </>
  );

  const className =
    "flex h-full min-w-0 flex-col rounded-xl border border-border bg-surface p-4 transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none";

  if (href) {
    return (
      <Link
        href={href}
        className={`${className} hover:border-border-strong hover:bg-surface-muted/40`}
      >
        {body}
      </Link>
    );
  }

  return <div className={className}>{body}</div>;
}
