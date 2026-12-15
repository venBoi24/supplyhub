import type { Metadata } from "next";
import { ArrowUpRight, Banknote, Receipt, Scale, Undo2 } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { StudioPageHead } from "@/components/vendor/studio-page-head";
import { formatMoney } from "@/features/catalog/money";
import {
  getVendorEarnings,
  getVendorMoneyRecords,
  type VendorLedgerEntry,
} from "@/features/payments/vendor-queries";
import { formatDate } from "@/lib/utils/format-date";
import { requireApprovedVendor } from "@/server/auth/guards";
import { getServerI18n } from "@/i18n/server";
import { cn } from "@/lib/utils/cn";
import type { CommissionEntryType, PayoutStatus } from "@/generated/prisma/enums";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("studio.earningsTitle"),
    robots: { index: false, follow: false },
  };
}

/** The row a seller needs to recognise, in the order the ledger writes them for one payment. */
const LEDGER_LABEL_KEYS: Record<CommissionEntryType, string> = {
  VENDOR_EARNING: "studio.money.entryEarning",
  PLATFORM_COMMISSION: "studio.money.entryCommission",
  PROVIDER_FEE: "studio.money.entryProviderFee",
};

const LEDGER_TONES: Record<CommissionEntryType, "success" | "clay" | "neutral"> = {
  VENDOR_EARNING: "success",
  PLATFORM_COMMISSION: "clay",
  PROVIDER_FEE: "neutral",
};

const PAYOUT_STATUS_KEYS: Record<PayoutStatus, string> = {
  PENDING: "payments.status.pending",
  APPROVED: "payments.status.approved",
  PROCESSING: "payments.status.processing",
  PAID: "payments.status.paymentPaid",
  RECONCILED: "payments.status.reconciled",
  FAILED: "payments.status.paymentFailed",
};

export default function VendorEarningsPage() {
  return (
    <Suspense fallback={<EarningsSkeleton />}>
      <VendorEarningsContent />
    </Suspense>
  );
}

async function VendorEarningsContent() {
  const [{ t, formatNumber }, { vendorId }] = await Promise.all([
    getServerI18n(),
    requireApprovedVendor("/vendor/earnings"),
  ]);
  const [earnings, records] = await Promise.all([
    getVendorEarnings(vendorId),
    getVendorMoneyRecords(vendorId),
  ]);
  const metrics = [
    { label: t("studio.recordedEarnings"), value: earnings.earningsCents },
    { label: t("studio.reservedForPayouts"), value: earnings.reservedCents },
    { label: t("studio.paidOut"), value: earnings.paidCents },
    { label: t("studio.available"), value: earnings.availableCents },
  ];
  const sales = records.sales;

  return (
    <>
      <StudioPageHead
        title={t("studio.earnings")}
        description={t("studio.earningsIntro", { currency: earnings.currency })}
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {metrics.map((metric) => (
          <div key={metric.label} className="rounded-xl border border-border bg-surface p-4">
            <p className="font-mono text-[0.625rem] font-medium tracking-[0.08em] text-muted-foreground uppercase">
              {metric.label}
            </p>
            <p className="mt-2 font-display text-[1.5rem] leading-none font-semibold tracking-[-0.03em]">
              {formatMoney(metric.value, earnings.currency)}
            </p>
          </div>
        ))}
      </div>

      <section aria-labelledby="sales-title" className="mt-6">
        <h2 id="sales-title" className="font-display text-lg font-semibold tracking-[-0.02em]">
          {t("studio.money.salesTitle")}
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">{t("studio.money.salesNote")}</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Figure
            icon={Banknote}
            label={t("studio.receipts.summaryGross")}
            value={formatMoney(sales.salesCents, sales.currency)}
            footnote={t("studio.money.ordersSold", { count: formatNumber(sales.salesCount) })}
          />
          <Figure
            icon={Scale}
            label={t("studio.money.completedRevenue")}
            value={formatMoney(sales.completedCents, sales.currency)}
            footnote={t("studio.money.ordersDelivered", {
              count: formatNumber(sales.completedCount),
            })}
          />
          <Figure
            icon={Undo2}
            label={t("studio.receipts.summaryCredited")}
            value={formatMoney(sales.creditedCents, sales.currency)}
            footnote={t("studio.money.creditedNote")}
            tone="text-danger"
          />
          <Figure
            icon={Receipt}
            label={t("studio.nav.receipts")}
            value=""
            footnote={t("studio.money.receiptsHint")}
            href="/vendor/receipts"
            linkLabel={t("studio.money.receiptsOpen")}
          />
        </div>
      </section>

      <section aria-labelledby="ledger-entries-title" className="mt-6">
        <h2
          id="ledger-entries-title"
          className="font-display text-lg font-semibold tracking-[-0.02em]"
        >
          {t("studio.money.recordsTitle")}
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">{t("studio.money.recordsIntro")}</p>
        {records.entries.length === 0 ? (
          <p className="mt-3 rounded-xl border border-border bg-surface p-6 text-sm text-muted-foreground">
            {t("studio.money.noEntries")}
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-border rounded-xl border border-border bg-surface">
            {records.entries.map((entry) => (
              <LedgerRow key={entry.id} entry={entry} t={t} formatMoney={formatMoney} />
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="refund-records-title" className="mt-6">
        <h2
          id="refund-records-title"
          className="font-display text-lg font-semibold tracking-[-0.02em]"
        >
          {t("studio.money.creditsTitle")}
        </h2>
        {records.credits.length === 0 ? (
          <p className="mt-3 rounded-xl border border-border bg-surface p-6 text-sm text-muted-foreground">
            {t("studio.money.noCredits")}
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-border rounded-xl border border-border bg-surface">
            {records.credits.map((credit) => (
              <li key={credit.id} className="flex flex-wrap items-start gap-x-4 gap-y-2 p-4">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                    {formatMoney(credit.amountCents, credit.currency)}
                    <Badge tone={credit.status === "SUCCEEDED" ? "success" : "clay"}>
                      {credit.status === "SUCCEEDED"
                        ? t("studio.receipts.creditSettled")
                        : t("studio.receipts.creditPending")}
                    </Badge>
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {credit.reason} · {formatDate(credit.createdAt)}
                  </p>
                  {credit.sharedOrder ? (
                    <p className="mt-1 text-[0.6875rem] text-muted-foreground">
                      {t("studio.money.creditShared")}
                    </p>
                  ) : null}
                </div>
                <span className="shrink-0 font-mono text-[0.6875rem] text-muted-foreground">
                  {credit.orderNumber}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="payout-history-title" className="mt-6">
        <h2
          id="payout-history-title"
          className="font-display text-lg font-semibold tracking-[-0.02em]"
        >
          {t("studio.payoutHistory")}
        </h2>
        {earnings.payouts.length === 0 ? (
          <p className="mt-3 rounded-xl border border-border bg-surface p-6 text-sm text-muted-foreground">
            {t("studio.noPayouts")}
          </p>
        ) : (
          <>
            {/* Phones: stacked rows that wrap in place — no horizontal scrolling. */}
            <ul className="mt-3 divide-y divide-border rounded-xl border border-border bg-surface sm:hidden">
              {earnings.payouts.map((payout) => (
                <li key={payout.id} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <span className="min-w-0 font-mono text-xs break-all">
                      {payout.reference ?? t("studio.pendingReference")}
                    </span>
                    <span className="shrink-0 text-xs">{t(PAYOUT_STATUS_KEYS[payout.status])}</span>
                  </div>
                  <div className="mt-1.5 flex items-start justify-between gap-3 text-xs">
                    <span className="min-w-0 break-words text-muted-foreground">
                      {formatDate(payout.periodStart)} – {formatDate(payout.periodEnd)}
                    </span>
                    <span className="shrink-0 font-mono tabular-nums">
                      {formatMoney(payout.amountCents, payout.currency)}
                    </span>
                  </div>
                  <p className="mt-1 text-[0.6563rem] text-muted-foreground">
                    {t("studio.updatedLabel", {
                      date: formatDate(payout.reconciledAt ?? payout.paidAt ?? payout.createdAt),
                    })}
                  </p>
                </li>
              ))}
            </ul>
            <div className="mt-3 hidden rounded-xl border border-border bg-surface sm:block">
              <table className="w-full table-fixed text-left text-sm">
                <thead className="bg-surface-muted/60">
                  <tr>
                    {[
                      t("studio.payoutReference"),
                      t("studio.payoutPeriod"),
                      t("common.total"),
                      t("common.status"),
                      t("studio.updatedColumn"),
                    ].map((heading) => (
                      <th
                        key={heading}
                        className="px-4 py-2.5 font-mono text-[0.5625rem] font-medium tracking-[0.1em] text-muted-foreground uppercase"
                      >
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {earnings.payouts.map((payout) => (
                    <tr key={payout.id}>
                      <td className="px-4 py-3 font-mono text-xs">
                        {payout.reference ?? t("studio.pendingReference")}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {formatDate(payout.periodStart)} – {formatDate(payout.periodEnd)}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs tabular-nums">
                        {formatMoney(payout.amountCents, payout.currency)}
                      </td>
                      <td className="px-4 py-3 text-xs">{t(PAYOUT_STATUS_KEYS[payout.status])}</td>
                      <td className="px-4 py-3 text-xs">
                        {formatDate(payout.reconciledAt ?? payout.paidAt ?? payout.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </>
  );
}

function Figure({
  icon: Icon,
  label,
  value,
  footnote,
  tone,
  href,
  linkLabel,
}: {
  icon: typeof Banknote;
  label: string;
  value: string;
  footnote: string;
  tone?: string;
  href?: string;
  linkLabel?: string;
}) {
  const body = (
    <>
      <p className="flex items-center gap-1.5 font-mono text-[0.625rem] font-medium tracking-[0.08em] text-muted-foreground uppercase">
        <Icon className="size-3.5 shrink-0" aria-hidden="true" />
        {label}
      </p>
      {value ? (
        <p
          className={cn(
            "mt-2 font-display text-[1.5rem] leading-none font-semibold tracking-[-0.03em]",
            tone,
          )}
        >
          {value}
        </p>
      ) : null}
      <p className="mt-2 text-[0.6875rem] leading-4 text-muted-foreground">{footnote}</p>
      {linkLabel ? (
        <p className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-accent">
          {linkLabel}
          <ArrowUpRight className="size-3.5" aria-hidden="true" />
        </p>
      ) : null}
    </>
  );

  const shell =
    "block h-full rounded-xl border border-border bg-surface p-4 transition-colors hover:border-border-strong hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none";

  return href ? (
    <Link href={href} className={shell}>
      {body}
    </Link>
  ) : (
    <div className={cn("rounded-xl border border-border bg-surface p-4", "h-full")}>{body}</div>
  );
}

function LedgerRow({
  entry,
  t,
  formatMoney,
}: {
  entry: VendorLedgerEntry;
  t: (key: string) => string;
  formatMoney: (cents: number, currency: string) => string;
}) {
  const inner = (
    <>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
          {t(LEDGER_LABEL_KEYS[entry.type])}
          <Badge tone={LEDGER_TONES[entry.type]}>{formatDate(entry.createdAt)}</Badge>
        </p>
      </div>
      <span className="shrink-0 font-mono text-sm tabular-nums">
        {formatMoney(entry.amountCents, entry.currency)}
      </span>
    </>
  );

  return (
    <li className="p-4">
      {entry.vendorOrderId ? (
        <Link
          href={`/vendor/orders/${entry.vendorOrderId}`}
          className="flex flex-wrap items-start gap-x-4 gap-y-1 rounded-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          {inner}
        </Link>
      ) : (
        <div className="flex flex-wrap items-start gap-x-4 gap-y-1">{inner}</div>
      )}
    </li>
  );
}

async function EarningsSkeleton() {
  const { t } = await getServerI18n();

  return (
    <div role="status" aria-label={t("studio.loadingEarnings")}>
      <div className="mb-5">
        <Skeleton className="h-7 w-32" />
        <Skeleton className="mt-2 h-3.5 w-80 max-w-full" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-24 w-full rounded-xl" />
        ))}
      </div>
      <Skeleton className="mt-6 h-64 w-full rounded-xl" />
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
