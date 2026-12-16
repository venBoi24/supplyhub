"use client";

import {
  Bell,
  CircleDot,
  Loader2,
  Package,
  ShieldCheck,
  ShoppingCart,
  Store,
  Truck,
  Users,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useRef, useState, useTransition } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils/cn";

export interface NotificationInboxItem {
  id: string;
  title: string;
  body: string | null;
  when: string;
  unread: boolean;
  group: string;
  groupLabel: string;
  href: string;
}

export interface NotificationInboxLabels {
  aria: string;
  heading: string;
  emptyTitle: string;
  emptyBody: string;
  viewAll: string;
  markAll: string;
  openAria: string;
}

const GROUP_ICON: Record<string, LucideIcon> = {
  deliveries: Truck,
  shop: ShieldCheck,
  sellers: Store,
  drivers: Users,
  catalog: Package,
  account: ShoppingCart,
  other: CircleDot,
};

/** Above this the badge reads "99+" rather than pushing the header wider. */
const BADGE_CAP = 99;

/**
 * The header bell: a compact panel anchored to the icon, not a full-screen takeover. It lists the most
 * recent notices with their unread state and time, and offers the two exits the panel can honestly promise —
 * the whole inbox, and clearing the badge.
 *
 * The panel belongs to no role. Which inbox it reads and where its exits go are the caller's, so a studio,
 * a courier dock and an admin header all answer from the same panel rather than each keeping a copy.
 *
 * A caller that passes a `readEndpoint` gets a row that settles itself as read on the way to the message.
 * Every row is a real `<form method="post">` aimed at that endpoint, and the menu item's own selection
 * handler submits it. That is deliberate twice over. A Radix menu item cancels the click that selects it, so
 * a `type="submit"` button nested inside one silently does nothing — the same failure that made the studio's
 * sign-out look dead. And because the endpoint answers with a bare 302, a phone whose JavaScript never booted
 * still opens its notifications instead of tapping a panel that cannot respond.
 *
 * Without an endpoint the rows are plain links, which is what an inbox whose notice marks itself read on
 * opening needs: nothing is written that the page has not asked for.
 */
export function NotificationInboxDropdown({
  items,
  unread,
  labels,
  readEndpoint,
  viewAllHref,
  className,
}: {
  items: readonly NotificationInboxItem[];
  unread: number;
  labels: NotificationInboxLabels;
  readEndpoint?: string;
  viewAllHref: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={labels.aria}
          className={cn(
            /* Below `lg` this sits on the navy dock, where `--surface` deliberately stays a light card, and at
               `lg` and up it sits on the dark chrome, where `--surface` is the panel's own colour. A filled
               `bg-surface` chip is white-on-white in the first case and invisible in the second, so the chip is
               a ghost until `lg`, then a translucent one. */
            "relative inline-flex size-11 items-center justify-center rounded-md border border-transparent text-muted-foreground transition-colors hover:bg-surface-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none lg:size-9 lg:border-border/70 lg:bg-surface-muted/60 lg:hover:border-border-strong lg:hover:bg-surface-muted",
            className,
          )}
        >
          <Bell className="size-4" aria-hidden="true" />
          {unread > 0 ? (
            <span
              aria-hidden="true"
              className="absolute -top-1.5 -right-1.5 grid min-w-[1.125rem] place-items-center rounded-full bg-accent px-1 py-0.5 text-[0.5625rem] leading-none font-semibold text-accent-foreground tabular-nums"
            >
              {unread > BADGE_CAP ? `${BADGE_CAP}+` : unread}
            </span>
          ) : null}
        </button>
      </DropdownMenuTrigger>

      {/* Capped to the available height so a long inbox scrolls inside the panel instead of running past
          the bottom of a phone screen, and capped to the viewport width so it can never overhang one. */}
      <DropdownMenuContent
        align="end"
        className="max-h-[min(28rem,var(--radix-dropdown-menu-content-available-height))] w-[min(23rem,calc(100vw-1.5rem))] overflow-y-auto overscroll-contain p-0"
        onCloseAutoFocus={(event) => {
          // The row that closed the menu is leaving the page; keeping focus on it would strand the
          // next tab press, so the bell takes it back instead.
          if (pending) event.preventDefault();
        }}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-border bg-surface/95 px-3.5 py-2.5 backdrop-blur">
          <p className="min-w-0 truncate font-mono text-[0.5625rem] tracking-[0.16em] text-muted-foreground uppercase">
            {labels.heading}
          </p>
          {readEndpoint && unread > 0 ? (
            <form method="post" action={readEndpoint}>
              <input type="hidden" name="all" value="1" />
              <button
                type="submit"
                disabled={pending}
                className="inline-flex items-center gap-1 rounded-sm text-[0.6875rem] font-medium text-accent underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60"
                onClick={(event) => {
                  event.preventDefault();
                  startTransition(() => {
                    event.currentTarget.form?.requestSubmit();
                  });
                }}
              >
                {pending ? <Loader2 className="size-3 animate-spin" aria-hidden="true" /> : null}
                {labels.markAll}
              </button>
            </form>
          ) : null}
        </div>

        {items.length === 0 ? (
          <div className="px-4 py-7 text-center">
            <p className="text-sm font-medium">{labels.emptyTitle}</p>
            <p className="mx-auto mt-1 max-w-[18rem] text-xs leading-5 text-muted-foreground">
              {labels.emptyBody}
            </p>
          </div>
        ) : (
          <ul className="p-1.5">
            {items.map((item) => (
              <NotificationRow
                key={item.id}
                item={item}
                openLabel={labels.openAria}
                readEndpoint={readEndpoint}
                onTrigger={(form) => {
                  setOpen(true);
                  startTransition(() => {
                    form.requestSubmit();
                  });
                }}
              />
            ))}
          </ul>
        )}

        <DropdownMenuSeparator className="mx-3.5" />

        <div className="px-3.5 pb-3">
          <Link
            href={viewAllHref}
            className="inline-flex min-h-9 w-full items-center justify-center rounded-md border border-border bg-surface-muted/50 px-3 text-xs font-medium transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            {labels.viewAll}
          </Link>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * One row. An unread notice is submitted to the read endpoint, which settles it and sends the reader to the
 * message; a notice already read is a plain link, because there is nothing left to write.
 */
function NotificationRow({
  item,
  openLabel,
  readEndpoint,
  onTrigger,
}: {
  item: NotificationInboxItem;
  openLabel: string;
  readEndpoint?: string;
  onTrigger: (form: HTMLFormElement) => void;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const Icon = GROUP_ICON[item.group] ?? CircleDot;

  const body = (
    <>
      <span
        aria-hidden="true"
        className={cn(
          "grid size-8 shrink-0 place-items-center rounded-lg",
          item.unread ? "bg-accent-soft text-accent" : "bg-surface-muted text-muted-foreground",
        )}
      >
        <Icon className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span
            className={cn(
              "min-w-0 flex-1 truncate text-[0.8125rem] leading-5",
              item.unread ? "font-semibold" : "font-medium text-muted-foreground",
            )}
          >
            {item.title}
          </span>
          <span className="shrink-0 font-mono text-[0.5625rem] tracking-wide text-muted-foreground tabular-nums">
            {item.when}
          </span>
        </span>
        {item.body ? (
          <span className="mt-0.5 line-clamp-2 text-[0.6875rem] leading-4 text-muted-foreground">
            {item.body}
          </span>
        ) : null}
      </span>
      {item.unread ? (
        <span aria-hidden="true" className="size-1.5 shrink-0 self-center rounded-full bg-accent" />
      ) : null}
    </>
  );

  const rowClassName = "w-full gap-2.5 rounded-lg px-2.5 py-2.5 text-left";

  if (!item.unread || !readEndpoint) {
    return (
      <li>
        <DropdownMenuItem asChild>
          <Link href={item.href} className={rowClassName}>
            {body}
          </Link>
        </DropdownMenuItem>
      </li>
    );
  }

  return (
    <li>
      <form ref={formRef} method="post" action={readEndpoint}>
        <input type="hidden" name="id" value={item.id} />
        <DropdownMenuItem
          className={rowClassName}
          aria-label={`${openLabel}: ${item.title}`}
          onSelect={(event) => {
            event.preventDefault();
            if (formRef.current) onTrigger(formRef.current);
          }}
        >
          {body}
        </DropdownMenuItem>
      </form>
    </li>
  );
}
