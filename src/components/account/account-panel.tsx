import type { ReactNode } from "react";

/**
 * The hairline panel every account section sits in — the buyer's copy of the seller workspace's
 * `StudioPanel`, with the same header row, the same body padding and the same footer note, so a
 * buyer panel and a seller panel are one shape rather than two that look alike.
 */
export function AccountPanel({
  id,
  title,
  eyebrow,
  icon: Icon,
  description,
  action,
  summary,
  children,
  footer,
  className = "",
  bodyClassName = "",
  headerClassName = "",
}: {
  id: string;
  title: string;
  eyebrow?: string;
  icon?: React.ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" | "false" }>;
  /** One quiet line under the title: what the section is for. */
  description?: string;
  action?: ReactNode;
  summary?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
  bodyClassName?: string;
  headerClassName?: string;
}) {
  return (
    <section
      aria-labelledby={id}
      className={`flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-surface ${className}`}
    >
      <div
        className={`flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b border-border px-4 py-3.5 sm:px-5 ${headerClassName}`}
      >
        <div className="min-w-0">
          {eyebrow ? <p className="eyebrow text-muted-foreground">{eyebrow}</p> : null}
          <h2
            id={id}
            className={`flex items-center gap-2 text-[0.8125rem] font-semibold tracking-[-0.01em] ${
              eyebrow ? "mt-1.5" : ""
            }`}
          >
            {Icon ? <Icon className="size-4 text-muted-foreground" aria-hidden="true" /> : null}
            {title}
          </h2>
          {description ? (
            <p className="mt-1.5 max-w-xl text-xs leading-5 text-muted-foreground">{description}</p>
          ) : null}
        </div>
        {action ? (
          <div className="flex shrink-0 flex-wrap items-center gap-1.5">{action}</div>
        ) : null}
      </div>

      {summary ? (
        <div className="border-b border-border bg-surface-muted/45 px-4 py-3 sm:px-5">
          {summary}
        </div>
      ) : null}

      <div className={`min-w-0 flex-1 px-4 py-4 sm:px-5 ${bodyClassName}`}>{children}</div>

      {footer ? (
        <div className="border-t border-border px-4 py-3 text-[0.6875rem] leading-4 text-muted-foreground sm:px-5">
          {footer}
        </div>
      ) : null}
    </section>
  );
}
