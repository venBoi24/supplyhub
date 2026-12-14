import type { LucideIcon } from "lucide-react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils/cn";

/** The two letters used wherever the workspace shows an avatar before the courier has uploaded a photo. */
export function courierHeaderInitials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join("") || "C"
  );
}

export function CourierPageHeader({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4 sm:mb-8">
      <div className="max-w-2xl min-w-0">
        {eyebrow ? (
          <p className="text-[0.6875rem] font-semibold tracking-[0.16em] text-accent uppercase">
            {eyebrow}
          </p>
        ) : null}
        <h1 className="mt-1.5 font-display text-[1.75rem] leading-[1.05] font-semibold tracking-[-0.04em] sm:text-4xl">
          {title}
        </h1>
        {description ? (
          <p className="mt-2 text-sm leading-6 text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {action ? <div className="flex shrink-0 flex-wrap gap-2">{action}</div> : null}
    </header>
  );
}

export function CourierPanel({
  children,
  className,
  id,
  as: Tag = "section",
}: {
  children: ReactNode;
  className?: string;
  id?: string;
  as?: "section" | "div" | "article";
}) {
  return (
    <Tag id={id} className={cn("courier-glass", className)}>
      {children}
    </Tag>
  );
}

export function CourierPanelHeading({
  icon: Icon,
  title,
  meta,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  meta?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-2 border-b border-border/60 px-4 py-3.5 sm:px-5",
        className,
      )}
    >
      <h2 className="flex items-center gap-2 text-sm font-semibold tracking-[-0.01em]">
        {Icon ? <Icon className="size-4 text-accent" aria-hidden="true" /> : null}
        {title}
      </h2>
      {meta}
    </div>
  );
}

export function CourierEmptyState({
  icon: Icon,
  title,
  body,
  action,
  className,
}: {
  icon: LucideIcon;
  title: string;
  body: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center px-5 py-10 text-center sm:py-12",
        className,
      )}
    >
      <span className="grid size-12 place-items-center rounded-2xl border border-border/70 bg-surface-muted/70 text-accent">
        <Icon className="size-5" aria-hidden="true" />
      </span>
      <p className="mt-3 text-sm font-semibold">{title}</p>
      <p className="mt-1 max-w-sm text-xs leading-5 text-muted-foreground">{body}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

/** The back affordance every settings subpage carries, so a category is never a dead end. */
export function CourierBackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      className="mb-4 inline-flex min-h-11 items-center gap-1.5 rounded-md text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <ChevronLeft className="size-4 shrink-0" aria-hidden="true" />
      {label}
    </Link>
  );
}

/**
 * A settings category. Each card opens its own dedicated subpage, so the landing page stays a list of
 * destinations rather than a wall of controls.
 */
export function CourierCategoryCard({
  href,
  icon: Icon,
  title,
  body,
  meta,
}: {
  href: string;
  icon: LucideIcon;
  title: string;
  body: string;
  meta?: ReactNode;
}) {
  return (
    <Link
      href={href}
      className="group flex items-start gap-3 rounded-[1rem] border border-border/70 bg-surface-sunken/40 p-4 transition-colors hover:border-accent/45 hover:bg-surface-muted/70 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-border/70 bg-surface-muted/70 text-accent">
        <Icon className="size-4.5" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className="block text-sm font-semibold tracking-[-0.01em]">{title}</span>
          {meta}
        </span>
        <span className="mt-1 block text-xs leading-5 text-muted-foreground">{body}</span>
      </span>
      <ChevronRight
        className="mt-1 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
        aria-hidden="true"
      />
    </Link>
  );
}

/**
 * One strip of section links, used by the delivery queue and the notification centre so both read the same
 * way. Each entry carries its own href because the default section deliberately has no query string.
 */
export function CourierTabStrip({
  label,
  active,
  tabs,
}: {
  label: string;
  active: string;
  tabs: { key: string; href: string; label: string; count?: number; icon: LucideIcon }[];
}) {
  return (
    <nav
      aria-label={label}
      className="mb-5 flex [scrollbar-width:none] gap-1.5 overflow-x-auto rounded-2xl border border-border/70 bg-surface-sunken/55 p-1.5 motion-safe:scroll-smooth [&::-webkit-scrollbar]:hidden"
    >
      {tabs.map((entry) => {
        const Icon = entry.icon;
        const isActive = entry.key === active;
        return (
          <Link
            key={entry.key}
            href={entry.href}
            aria-current={isActive ? "page" : undefined}
            className={cn(
              "flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-3.5 text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
              isActive
                ? "bg-accent-soft font-semibold text-foreground shadow-[inset_0_0_0_1px_rgb(139_92_246/0.32)]"
                : "font-medium text-muted-foreground transition-colors hover:bg-surface-muted hover:text-foreground",
            )}
          >
            <Icon className="size-4" aria-hidden="true" />
            {entry.label}
            {entry.count === undefined ? null : (
              <span className="rounded-full bg-surface-sunken/80 px-1.5 py-0.5 text-[0.6875rem] font-medium text-muted-foreground tabular-nums">
                {entry.count}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

/** A read-only fact list: the stored value is the only thing that ever appears on the right. */
export function CourierFacts({
  items,
  className,
}: {
  items: { label: string; value: ReactNode }[];
  className?: string;
}) {
  return (
    <dl className={cn("grid gap-3 text-xs sm:grid-cols-2", className)}>
      {items.map((item) => (
        <div key={item.label} className="min-w-0">
          <dt className="text-muted-foreground">{item.label}</dt>
          <dd className="mt-1 min-w-0 font-medium break-words">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * One figure the server actually counted. Colour is deliberately absent: status already speaks through
 * badges, so a number about parcels or money reads the same way whatever panel it sits in.
 */
export function CourierStatTile({
  icon: Icon,
  label,
  value,
  meta,
}: {
  icon?: LucideIcon;
  label: string;
  value: ReactNode;
  meta?: ReactNode;
}) {
  return (
    <div className="rounded-[1rem] border border-border/70 bg-surface-sunken/40 p-4">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {Icon ? <Icon className="size-3.5 shrink-0" aria-hidden="true" /> : null}
        <span className="min-w-0">{label}</span>
      </p>
      <p className="mt-2 font-display text-2xl leading-none font-semibold tracking-[-0.03em] tabular-nums">
        {value}
      </p>
      {meta ? (
        <p className="mt-2 text-[0.6875rem] leading-4 text-muted-foreground">{meta}</p>
      ) : null}
    </div>
  );
}

/**
 * A share of something real, already divided by its own basis. The label states the denominator so the bar
 * is never read as a rate the backend does not actually track.
 */
export function CourierRatioBar({
  share,
  label,
  caption,
}: {
  share: number;
  label: string;
  caption: string;
}) {
  const percent = Math.round(Math.min(Math.max(share, 0), 1) * 100);

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="text-xs font-medium">{label}</p>
        <p className="text-xs text-muted-foreground tabular-nums">{`${percent}%`}</p>
      </div>
      <div
        role="progressbar"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label}
        className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-sunken"
      >
        <div className="h-full rounded-full bg-accent" style={{ width: `${percent}%` }} />
      </div>
      <p className="mt-1.5 text-[0.6875rem] leading-4 text-muted-foreground">{caption}</p>
    </div>
  );
}
