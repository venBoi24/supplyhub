import type { ReactNode } from "react";

/**
 * The buyer's page head: the same shape the seller workspace's `StudioPageHead` is built from, so a
 * buyer page and a seller page read as one console.
 *
 * The title is a console title, not a storefront headline — the buyer is working inside the account,
 * not browsing, so the type is the smaller, denser one and the description sits under it in the quiet
 * body size the studio uses.
 */
export function AccountPageHead({
  title,
  description,
  note,
  action,
  titleClassName,
}: {
  title: string;
  description?: string;
  /** A second, quieter line: the rule that applies after this page, not the instruction on it. */
  note?: string;
  action?: ReactNode;
  /** For a title that is a reference number rather than a word. */
  titleClassName?: string;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1
          className={`font-display text-2xl font-semibold tracking-[-0.03em] text-balance sm:text-[1.75rem] ${
            titleClassName ?? ""
          }`}
        >
          {title}
        </h1>
        {description ? (
          <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground sm:text-[0.8125rem]">
            {description}
          </p>
        ) : null}
        {note ? (
          <p className="mt-2 max-w-2xl text-xs leading-5 text-muted-foreground">{note}</p>
        ) : null}
      </div>
      {action ? <div className="flex flex-wrap items-center gap-2">{action}</div> : null}
    </div>
  );
}
