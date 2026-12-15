import type { Metadata } from "next";
import { FileText, Search } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { z } from "zod";

import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { OrderStatusPill } from "@/components/vendor/order-status-pill";
import { ORDER_STATUS_LABEL_KEYS } from "@/features/checkout/status";
import { StudioPageHead } from "@/components/vendor/studio-page-head";
import { parseSearchTerm } from "@/features/admin/filters";
import { getVendorForOwner } from "@/features/vendors/queries";
import { listVendorReceipts, summarizeReceipts, type Receipt } from "@/features/vendors/receipts";
import { getServerI18n } from "@/i18n/server";
import type { Translator } from "@/i18n/dictionary";
import { formatDate } from "@/lib/utils/format-date";
import { requireVendorStudioRead } from "@/server/auth/guards";
import type { OrderStatus } from "@/generated/prisma/enums";
import { cn } from "@/lib/utils/cn";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("studio.receipts.title"),
    description: t("studio.receipts.intro"),
    robots: { index: false, follow: false },
  };
}

export const instant = false;

/** The states a sale is worth receipting. An unpaid basket is not a sale. */
const STATUS_FILTERS = ["PAID", "PROCESSING", "SHIPPED", "DELIVERED", "CANCELLED"] as const;

const dateParam = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

function searchParamValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** A day the seller typed, as the bound that starts or ends it. A malformed date filters nothing. */
function dayBound(value: string | undefined, edge: "start" | "end"): Date | undefined {
  if (!value) return undefined;
  const parsed = dateParam.safeParse(value);
  if (!parsed.success) return undefined;

  const date = new Date(`${parsed.data}T00:00:00`);
  if (Number.isNaN(date.getTime())) return undefined;

  return edge === "start" ? date : new Date(date.getTime() + 24 * 60 * 60 * 1000 - 1);
}

export default function StudioReceiptsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense fallback={<ReceiptsSkeleton />}>
      <ReceiptsContent searchParams={searchParams} />
    </Suspense>
  );
}

/**
 * The shop's sales ledger: one line per order this shop sold on, newest first.
 *
 * Filtering is a plain `GET` form rather than client state, so the ledger narrows on a phone that never
 * hydrated, a filtered view can be pasted into a support chat, and the back button returns to the filter the
 * seller had. Every read carries the vendor id taken from the session — never one read from the URL — so a
 * query string cannot widen this ledger into another shop's sales.
 */
async function ReceiptsContent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ t, formatNumber, formatCurrency }, access, params] = await Promise.all([
    getServerI18n(),
    requireVendorStudioRead("/vendor/receipts"),
    searchParams,
  ]);
  const { actor, vendorId } = access;
  const vendor = await getVendorForOwner(actor.id);

  const search = parseSearchTerm(params.q);
  const statusParam = searchParamValue(params.status);
  const status = (STATUS_FILTERS as readonly string[]).includes(statusParam ?? "")
    ? (statusParam as OrderStatus)
    : undefined;
  const fromParam = searchParamValue(params.from);
  const toParam = searchParamValue(params.to);

  const receipts = await listVendorReceipts(vendorId, {
    search,
    statuses: status ? [status] : undefined,
    from: dayBound(fromParam, "start"),
    to: dayBound(toParam, "end"),
    shopSlug: vendor?.slug ?? null,
  });
  const summary = summarizeReceipts(receipts);
  const ledgerCurrency = summary.currencies[0] ?? "TZS";
  const money = (cents: number) => formatCurrency(cents, ledgerCurrency);
  const hasFilters = Boolean(search || status || fromParam || toParam);

  return (
    <>
      <StudioPageHead
        title={t("studio.receipts.title")}
        description={t("studio.receipts.intro")}
        note={
          receipts.length === 0
            ? undefined
            : t("studio.receipts.noteSummary", {
                count: formatNumber(receipts.length),
                gross: money(summary.grossCents),
              })
        }
      />

      <form
        method="get"
        className="mb-5 grid gap-2 rounded-xl border border-border bg-surface p-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_auto_auto_auto]"
      >
        <label className="flex min-w-0 items-center gap-2 rounded-md border border-border bg-background px-3 focus-within:border-border-strong">
          <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="sr-only">{t("studio.receipts.searchLabel")}</span>
          <input
            type="search"
            name="q"
            defaultValue={search ?? ""}
            placeholder={t("studio.receipts.searchPlaceholder")}
            className="min-w-0 flex-1 bg-transparent py-2.5 text-[0.9375rem] outline-none"
          />
        </label>

        <label className="flex min-w-0 items-center gap-2 rounded-md border border-border bg-background px-3 focus-within:border-border-strong">
          <span className="shrink-0 text-[0.6875rem] text-muted-foreground">
            {t("studio.receipts.statusLabel")}
          </span>
          <select
            name="status"
            defaultValue={status ?? ""}
            className="min-w-0 flex-1 bg-transparent py-2.5 text-[0.9375rem] outline-none"
          >
            <option value="">{t("studio.receipts.statusAny")}</option>
            {STATUS_FILTERS.map((option) => (
              <option key={option} value={option}>
                {t(ORDER_STATUS_LABEL_KEYS[option])}
              </option>
            ))}
          </select>
        </label>

        <DateField name="from" label={t("studio.receipts.fromLabel")} value={fromParam ?? ""} />
        <DateField name="to" label={t("studio.receipts.toLabel")} value={toParam ?? ""} />

        <div className="flex items-center gap-2">
          <button
            type="submit"
            className="inline-flex min-h-10 flex-1 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none sm:flex-none"
          >
            {t("studio.receipts.apply")}
          </button>
          {hasFilters ? (
            <Link
              href="/vendor/receipts"
              className="inline-flex min-h-10 items-center rounded-md border border-border px-3 text-sm text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {t("common.clear")}
            </Link>
          ) : null}
        </div>
      </form>

      {receipts.length === 0 ? (
        <EmptyState
          icon={<FileText className="size-5" aria-hidden="true" />}
          title={
            hasFilters ? t("studio.receipts.emptyFilteredTitle") : t("studio.receipts.emptyTitle")
          }
          description={
            hasFilters ? t("studio.receipts.emptyFilteredBody") : t("studio.receipts.emptyBody")
          }
        >
          {hasFilters ? (
            <Link
              href="/vendor/receipts"
              className="inline-flex min-h-10 items-center rounded-md border border-border bg-surface px-4 text-sm font-medium transition-colors hover:border-border-strong focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {t("studio.receipts.clearFilters")}
            </Link>
          ) : (
            <Link
              href="/vendor/products"
              className="inline-flex min-h-10 items-center rounded-md bg-accent px-4 text-sm font-medium transition-colors hover:bg-accent/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {t("studio.receipts.emptyAction")}
            </Link>
          )}
        </EmptyState>
      ) : (
        <>
          <dl className="mb-4 flex flex-wrap gap-x-6 gap-y-3 rounded-xl border border-border bg-surface px-4 py-3">
            <SummaryTerm
              label={t("studio.receipts.summaryPaid")}
              value={formatNumber(summary.paidCount)}
            />
            <SummaryTerm
              label={t("studio.receipts.summaryGross")}
              value={money(summary.grossCents)}
            />
            <SummaryTerm
              label={t("studio.receipts.summaryCredited")}
              value={money(summary.creditedCents)}
              tone={summary.creditedCents > 0 ? "text-danger" : undefined}
            />
          </dl>

          <ul className="overflow-hidden rounded-xl border border-border bg-surface">
            {receipts.map((receipt) => (
              <ReceiptRow
                key={receipt.vendorOrderId}
                receipt={receipt}
                t={t}
                money={(cents) => formatCurrency(cents, receipt.currency)}
              />
            ))}
          </ul>

          <p className="mt-5 text-[0.6875rem] leading-5 text-muted-foreground">
            {t("studio.receipts.fiscalNote")}
          </p>
        </>
      )}
    </>
  );
}

/**
 * One sale. The receipt reference leads because that is the string a buyer quotes; the shop's subtotal
 * leads the right edge because that is the figure the seller is checking.
 */
function ReceiptRow({
  receipt,
  t,
  money,
}: {
  receipt: Receipt;
  t: Translator;
  money: (cents: number) => string;
}) {
  const credited = receipt.creditNotes.some((note) => note.status === "SUCCEEDED");

  return (
    <li className="border-b border-border last:border-b-0">
      <Link
        href={`/vendor/receipts/${receipt.vendorOrderId}`}
        className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5 transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset sm:px-5"
      >
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[0.8125rem] font-medium tracking-tight tabular-nums">
              {receipt.receiptNumber}
            </span>
            <OrderStatusPill status={receipt.status} />
            {credited ? (
              <span className="rounded-full bg-clay/15 px-1.5 py-0.5 text-[0.5625rem] font-semibold tracking-wide text-clay uppercase">
                {t("studio.receipts.creditedBadge")}
              </span>
            ) : null}
          </span>
          <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.6875rem] text-muted-foreground">
            <span className="tabular-nums">{formatDate(receipt.saleDate)}</span>
            <span aria-hidden="true">·</span>
            <span>
              {t("studio.receipts.lineCount", {
                count: receipt.lines.length,
                units: formatLineUnits(receipt),
              })}
            </span>
            <span aria-hidden="true">·</span>
            <span className="truncate">{receipt.buyerName}</span>
          </span>
        </span>
        <span className="shrink-0 text-end">
          <span className="block font-display text-[0.9375rem] font-semibold tabular-nums">
            {money(receipt.subtotalCents)}
          </span>
          <span className="mt-0.5 block text-[0.625rem] text-muted-foreground">
            {t("studio.receipts.open")}
          </span>
        </span>
      </Link>
    </li>
  );
}

/** How many individual objects the sale moved, which is what a seller counts on a counter. */
function formatLineUnits(receipt: Receipt): string {
  return String(receipt.lines.reduce((total, line) => total + line.quantity, 0));
}

function SummaryTerm({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[0.625rem] tracking-[0.06em] text-muted-foreground uppercase">{label}</dt>
      <dd className={cn("mt-0.5 font-display text-sm font-semibold tabular-nums", tone)}>
        {value}
      </dd>
    </div>
  );
}

function DateField({ name, label, value }: { name: string; label: string; value: string }) {
  return (
    <label className="flex min-w-0 items-center gap-2 rounded-md border border-border bg-background px-3 focus-within:border-border-strong">
      <span className="shrink-0 text-[0.6875rem] text-muted-foreground">{label}</span>
      <input
        type="date"
        name={name}
        defaultValue={value}
        className="min-w-0 flex-1 bg-transparent py-2.5 text-[0.9375rem] outline-none"
      />
    </label>
  );
}

async function ReceiptsSkeleton() {
  const { t } = await getServerI18n();

  return (
    <div role="status" aria-label={t("common.loading")}>
      <Skeleton className="h-7 w-44" />
      <Skeleton className="mt-5 h-24 w-full rounded-xl" />
      <Skeleton className="mt-4 h-72 w-full rounded-xl" />
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}
