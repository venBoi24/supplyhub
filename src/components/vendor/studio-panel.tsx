import type { ReactNode } from "react";

/**
 * The hairline panel every overview section sits in.
 *
 * Studio surfaces already use `rounded-xl border border-border bg-surface` with a bordered
 * header row; this keeps that shape in one place so a section header, a scroll region and a
 * footer note line up across the dashboard instead of drifting a pixel per panel.
 */
export function StudioPanel({
  id,
  title,
  eyebrow,
  action,
  summary,
  children,
  footer,
  className = "",
  bodyClassName = "",
}: {
  id: string;
  title: string;
  eyebrow?: string;
  action?: ReactNode;
  summary?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section
      aria-labelledby={id}
      className={`flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-surface ${className}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b border-border px-4 py-3.5 sm:px-5">
        <div className="min-w-0">
          {eyebrow ? <p className="eyebrow text-muted-foreground">{eyebrow}</p> : null}
          <h2
            id={id}
            className={`min-w-0 text-[0.8125rem] font-semibold tracking-[-0.01em] ${
              eyebrow ? "mt-1.5" : ""
            }`}
          >
            {title}
          </h2>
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
