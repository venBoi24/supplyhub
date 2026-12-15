import type { Metadata } from "next";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { OrderStatusPill } from "@/components/vendor/order-status-pill";
import { ReceiptPrintControls } from "@/components/vendor/receipt-print-controls";
import { getVendorReceipt } from "@/features/vendors/receipts";
import { getServerI18n } from "@/i18n/server";
import { formatDate, formatDateTime } from "@/lib/utils/format-date";
import { requireVendorStudioRead } from "@/server/auth/guards";
import { cn } from "@/lib/utils/cn";

export const instant = false;

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("studio.receipts.detailTitle"),
    robots: { index: false, follow: false },
  };
}

const paramsSchema = z.object({ id: z.string().uuid() });

/**
 * One sale, drawn as the document it stands for.
 *
 * Every figure on the sheet comes from the `order_items` snapshot taken when the buyer checked out, so this
 * page cannot drift from what was actually sold even after the product's price, name or stock has changed.
 * Nothing is added for presentation: order-level tax and discounts belong to the marketplace's own total,
 * not to this shop's slice, so they are stated as out of scope rather than guessed at.
 */
export default async function StudioReceiptDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const parsed = paramsSchema.safeParse(await params);
  if (!parsed.success) {
    notFound();
  }

  const [{ t, formatCurrency, formatNumber }, { vendorId }] = await Promise.all([
    getServerI18n(),
    requireVendorStudioRead("/vendor/receipts"),
  ]);

  const receipt = await getVendorReceipt(vendorId, parsed.data.id);
  if (!receipt) {
    notFound();
  }

  const money = (cents: number) => formatCurrency(cents, receipt.currency);
  const units = receipt.lines.reduce((total, line) => total + line.quantity, 0);
  const completedNotes = receipt.creditNotes.filter((note) => note.status === "SUCCEEDED");
  const pendingNotes = receipt.creditNotes.filter((note) => note.status === "PENDING");
  const creditedCents = completedNotes.reduce((total, note) => total + note.amountCents, 0);
  const netCents = receipt.subtotalCents - creditedCents;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/vendor/receipts"
          className="inline-flex min-h-9 items-center gap-1.5 rounded-md text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          {t("studio.receipts.back")}
        </Link>
        <ReceiptPrintControls
          labels={{
            print: t("studio.receipts.print"),
            pdf: t("studio.receipts.downloadPdf"),
            pdfHint: t("studio.receipts.pdfHint"),
            pending: t("studio.receipts.preparing"),
          }}
        />
      </div>

      <article
        className="receipt-sheet receipt-print-area mx-auto w-full max-w-[46rem] overflow-hidden rounded-xl border border-border bg-surface shadow-[0_20px_50px_-38px_rgb(2_6_23/0.45)]"
        aria-labelledby="receipt-number-heading"
      >
        <span aria-hidden="true" className="receipt-perf receipt-perf--top block" />

        <div className="px-5 pb-6 sm:px-8">
          <header className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex min-w-0 items-start gap-3">
              <span
                aria-hidden="true"
                className="grid size-11 shrink-0 place-items-center rounded-lg bg-primary font-display text-[0.9375rem] font-semibold text-primary-foreground"
              >
                {(receipt.shopName.trim().charAt(0) || "?").toUpperCase()}
              </span>
              <div className="min-w-0">
                <p className="truncate font-display text-[1.0625rem] leading-6 font-semibold tracking-[-0.02em]">
                  {receipt.shopName}
                </p>
                {receipt.shopSlug ? (
                  <p className="mt-0.5 truncate font-mono text-[0.6875rem] text-muted-foreground">
                    /{receipt.shopSlug}
                  </p>
                ) : null}
              </div>
            </div>
            <p className="receipt-stamp shrink-0 text-[0.625rem] font-medium text-muted-foreground">
              {t("studio.receipts.kind")}
            </p>
          </header>

          <h1
            id="receipt-number-heading"
            className="mt-6 font-mono text-[1.375rem] leading-7 font-semibold tracking-[-0.02em] text-balance break-all sm:text-[1.5rem]"
          >
            {receipt.receiptNumber}
          </h1>

          <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 border-b border-border pb-5 sm:grid-cols-3">
            <Meta
              label={t("studio.receipts.fieldSaleDate")}
              value={formatDateTime(receipt.saleDate)}
            />
            <Meta
              label={t("studio.receipts.fieldPaidAt")}
              value={receipt.paidAt ? formatDateTime(receipt.paidAt) : t("studio.receipts.unpaid")}
            />
            <Meta label={t("studio.receipts.fieldOrder")} value={receipt.orderNumber} mono />
            <Meta label={t("studio.receipts.fieldBuyer")} value={receipt.buyerName} />
            <Meta label={t("studio.receipts.fieldCurrency")} value={receipt.currency} mono />
            <Meta
              label={t("studio.receipts.fieldPayment")}
              value={
                receipt.paidAt ? t("studio.receipts.paid") : t("studio.receipts.awaitingPayment")
              }
            />
          </dl>

          <table className="mt-5 w-full border-collapse text-left text-[0.8125rem]">
            <caption className="receipt-stamp mb-2 text-start text-[0.5625rem] text-muted-foreground">
              {t("studio.receipts.linesCaption")}
            </caption>
            <thead>
              <tr>
                <th className="pr-2 pb-2 text-[0.5625rem] font-medium tracking-[0.1em] text-muted-foreground uppercase">
                  {t("studio.receipts.colItem")}
                </th>
                <th className="px-2 pb-2 text-end text-[0.5625rem] font-medium tracking-[0.1em] text-muted-foreground uppercase">
                  {t("studio.receipts.colQty")}
                </th>
                <th className="px-2 pb-2 text-end text-[0.5625rem] font-medium tracking-[0.1em] text-muted-foreground uppercase">
                  {t("studio.receipts.colUnit")}
                </th>
                <th className="pb-2 pl-2 text-end text-[0.5625rem] font-medium tracking-[0.1em] text-muted-foreground uppercase">
                  {t("studio.receipts.colTotal")}
                </th>
              </tr>
            </thead>
            <tbody>
              {receipt.lines.map((line, index) => (
                <tr key={`${line.sku}-${index}`} className="border-t border-border/70 align-top">
                  <td className="py-2.5 pr-2">
                    <span className="block font-medium break-words">{line.productName}</span>
                    <span className="mt-0.5 block font-mono text-[0.625rem] text-muted-foreground">
                      {line.sku}
                    </span>
                  </td>
                  <td className="px-2 py-2.5 text-end tabular-nums">
                    {formatNumber(line.quantity)}
                  </td>
                  <td className="px-2 py-2.5 text-end font-mono text-[0.75rem]">
                    {money(line.unitPriceCents)}
                  </td>
                  <td className="py-2.5 pl-2 text-end font-mono text-[0.75rem] font-medium">
                    {money(line.lineTotalCents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="receipt-rule mt-4" />

          <dl className="mt-4 space-y-2 text-[0.8125rem]">
            <Total
              label={t("studio.receipts.totalUnits", { count: formatNumber(units) })}
              value=""
              quiet
            />
            <Total label={t("studio.receipts.totalShop")} value={money(receipt.subtotalCents)} />
            {creditedCents > 0 ? (
              <Total
                label={t("studio.receipts.totalCredited")}
                value={`−${money(creditedCents)}`}
                tone="text-danger"
              />
            ) : null}
            <div className="receipt-rule flex items-baseline justify-between gap-4 pt-3">
              <dt className="font-display text-[0.9375rem] font-semibold">
                {t("studio.receipts.totalNet")}
              </dt>
              <dd className="font-display text-[1.125rem] font-semibold">{money(netCents)}</dd>
            </div>
          </dl>

          {receipt.creditNotes.length > 0 ? (
            <section className="mt-6">
              <h2 className="receipt-stamp text-[0.5625rem] text-muted-foreground">
                {t("studio.receipts.creditNotesHeading")}
              </h2>
              <ul className="mt-2 space-y-2">
                {receipt.creditNotes.map((note) => (
                  <li
                    key={note.id}
                    className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded-md border border-border bg-background/60 px-3 py-2"
                  >
                    <span className="min-w-0 text-[0.75rem]">
                      <span className="font-medium">{note.reason}</span>
                      <span className="mt-0.5 block text-[0.625rem] text-muted-foreground">
                        {formatDate(note.createdAt)} ·{" "}
                        {note.status === "SUCCEEDED"
                          ? t("studio.receipts.creditSettled")
                          : t("studio.receipts.creditPending")}
                      </span>
                    </span>
                    <span className="font-mono text-[0.8125rem]">
                      {formatCurrency(note.amountCents, note.currency)}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-[0.625rem] leading-4 text-muted-foreground">
                {receipt.sharedOrder
                  ? t("studio.receipts.creditNoteSharedOrder")
                  : t("studio.receipts.creditNoteWholeOrder")}
              </p>
            </section>
          ) : null}

          <footer className="mt-7 space-y-1.5 border-t border-border pt-4 text-[0.625rem] leading-4 text-muted-foreground">
            <p>{t("studio.receipts.fiscalNote")}</p>
            <p>{t("studio.receipts.scopeNote")}</p>
            {pendingNotes.length > 0 ? <p>{t("studio.receipts.pendingCreditNote")}</p> : null}
          </footer>
        </div>

        <span aria-hidden="true" className="receipt-perf block" />
      </article>

      <div className="mx-auto mt-5 flex w-full max-w-[46rem] flex-wrap items-center gap-2">
        <OrderStatusPill status={receipt.status} />
        <Link
          href={`/vendor/orders/${receipt.vendorOrderId}`}
          className="rounded-sm text-xs font-medium text-accent underline-offset-4 transition-colors hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          {t("studio.receipts.openOrder")}
        </Link>
      </div>
    </>
  );
}

function Meta({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="receipt-stamp text-[0.5rem] text-muted-foreground">{label}</dt>
      <dd
        className={cn(
          "mt-1 text-[0.8125rem] leading-5 break-words",
          mono ? "font-mono text-[0.75rem]" : "font-medium",
        )}
      >
        {value}
      </dd>
    </div>
  );
}

function Total({
  label,
  value,
  tone,
  quiet,
}: {
  label: string;
  value: string;
  tone?: string;
  quiet?: boolean;
}) {
  return (
    <div
      className={cn("flex items-baseline justify-between gap-4", quiet && "text-muted-foreground")}
    >
      <dt>{label}</dt>
      <dd className={cn("font-mono text-[0.8125rem]", tone)}>{value}</dd>
    </div>
  );
}
