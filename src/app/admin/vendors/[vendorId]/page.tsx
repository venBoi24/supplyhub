import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, FileText, Store } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Suspense } from "react";

import { ActionForm } from "@/components/delivery/action-form";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { PageShell } from "@/components/storefront/page-shell";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { VendorReviewActions } from "@/components/vendors/vendor-review-actions";
import { VendorStatusBadge } from "@/components/vendors/vendor-status-badge";
import { DOCUMENT_STATUS_LABEL_KEYS, documentStatusTone } from "@/features/delivery/status";
import { reviewVendorDocumentAction } from "@/features/vendors/actions";
import { getVendorById } from "@/features/vendors/queries";
import {
  evaluateApprovalReadiness,
  type ApprovalReadinessReason,
} from "@/features/vendors/verification";
import { Badge } from "@/components/ui/badge";
import { searchParamValue } from "@/features/admin/filters";
import { getServerI18n } from "@/i18n/server";
import { requireAdmin } from "@/server/auth/guards";
import type { VendorDocumentSummary } from "@/features/vendors/queries";

/** What the shop decision is waiting on, said the way the approve action refuses. */
const APPROVAL_NOTICE_KEYS = {
  ready: "admin.approvalReadyNotice",
  no_documents: "admin.noVerificationDocuments",
  incomplete: "admin.errors.approvalSetIncomplete",
  needs_attention: "admin.errors.approvalSetNeedsAttention",
} as const satisfies Record<ApprovalReadinessReason, string>;

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("admin.vendorReviewMetaTitle"),
    robots: { index: false, follow: false },
  };
}

export default function AdminVendorReviewPage({
  params,
  searchParams,
}: PageProps<"/admin/vendors/[vendorId]">) {
  return (
    <Suspense fallback={<ReviewSkeleton />}>
      <ReviewContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

/**
 * The page an administrator needs before pressing Approve: the company and shop answers the
 * seller gave, and the face photo and NIDA scan behind the private document route. The list
 * page deliberately has no images so identity documents are not loaded for every row.
 */
async function ReviewContent({
  params,
  searchParams,
}: {
  params: PageProps<"/admin/vendors/[vendorId]">["params"];
  searchParams: PageProps<"/admin/vendors/[vendorId]">["searchParams"];
}) {
  const { t, formatDate } = await getServerI18n();
  await requireAdmin();
  const [routeParams, query] = await Promise.all([params, searchParams]);
  const vendor = await getVendorById(routeParams.vendorId);

  if (!vendor) notFound();

  const reviewed = searchParamValue(query.reviewed);
  const review = evaluateApprovalReadiness(vendor.documents);
  const awaitingDecision = review.awaitingDecision;
  // A complete pack that is simply still with the reviewer needs no banner. A pack that is fully
  // decided, or that cannot be approved at all, needs the reviewer told which of the two it is.
  const noticeReason =
    review.reason === "ready" && awaitingDecision.length > 0 ? null : review.reason;

  return (
    <PageShell className="pt-8 sm:pt-12">
      <Link
        href="/admin/vendors"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        {t("admin.backToVendors")}
      </Link>

      <div className="mt-5 border-b border-border pb-7">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-display text-3xl font-medium tracking-[-0.03em] text-balance sm:text-4xl">
            {vendor.name}
          </h1>
          <VendorStatusBadge status={vendor.status} />
        </div>
        <p className="mt-2 font-mono text-[0.6875rem] tracking-[0.1em] text-muted-foreground">
          /{vendor.slug}
        </p>
        <dl className="mt-5 flex flex-wrap gap-x-8 gap-y-2 text-sm">
          <div>
            <dt className="inline text-muted-foreground">{t("admin.ownerLabel")} </dt>
            <dd className="inline font-medium">{vendor.owner.name}</dd>
          </div>
          <div>
            <dt className="inline text-muted-foreground">{t("auth.email")} </dt>
            <dd className="inline font-medium break-all">{vendor.owner.email}</dd>
          </div>
          <div>
            <dt className="inline text-muted-foreground">{t("studio.submitted")} </dt>
            <dd className="inline font-medium">
              {formatDate(vendor.verificationSubmittedAt ?? vendor.createdAt)}
            </dd>
          </div>
        </dl>
      </div>

      {reviewed === "approved" ? (
        <Notice tone="success" className="mt-7">
          {t("admin.noticeStudioApproved")}
        </Notice>
      ) : null}
      {reviewed === "rejected" ? (
        <Notice tone="warning" className="mt-7">
          {t("admin.noticeApplicationRejected")}
        </Notice>
      ) : null}

      {vendor.status === "PENDING" && noticeReason ? (
        <Notice tone={review.canApprove ? "success" : "warning"} className="mt-7">
          {t(APPROVAL_NOTICE_KEYS[noticeReason])}
        </Notice>
      ) : null}

      <div className="mt-7 grid gap-5 lg:grid-cols-2">
        <DetailCard title={t("studio.companyDetails")} icon={Store}>
          <Row label={t("studio.companyName")} value={vendor.companyName ?? vendor.name} />
          <Row label={t("studio.businessType")} value={vendor.businessType ?? "—"} />
          <Row
            label={t("studio.businessDescription")}
            value={vendor.businessDescription ?? vendor.description ?? ""}
            multiline
          />
          <Row
            label={t("studio.additionalBusinessInfo")}
            value={vendor.additionalInfo ?? ""}
            multiline
          />
          <Row
            label={t("studio.intendedProducts")}
            value={vendor.departments
              .map((d) => d.category.name)
              .filter(Boolean)
              .join(", ")}
          />
        </DetailCard>

        <DetailCard title={t("studio.shopDetails")} icon={FileText}>
          <Row label={t("studio.shopName")} value={vendor.name} />
          <Row label={t("studio.onboarding.shopHandle")} value={`/${vendor.slug}`} dir="ltr" />
          <Row label={t("studio.shopPhone")} value={vendor.contactPhone ?? ""} dir="ltr" />
          <Row label={t("studio.shopDescription")} value={vendor.description ?? ""} multiline />
          <Row
            label={t("studio.shopLocation")}
            value={vendor.address ?? vendor.location ?? ""}
            multiline
          />
          <Row
            label={t("studio.coordinates")}
            value={
              vendor.latitude !== null && vendor.longitude !== null
                ? `${vendor.latitude.toString()}, ${vendor.longitude.toString()}`
                : ""
            }
            dir="ltr"
          />
        </DetailCard>
      </div>

      <section className="mt-5 rounded-xl border border-border bg-surface p-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-xl font-medium tracking-[-0.02em]">
            {t("admin.verificationDocuments")}
          </h2>
          <p className="text-xs text-muted-foreground">
            {t("admin.documentsWaiting", {
              pending: String(awaitingDecision.length),
              total: String(vendor.documents.length),
            })}
          </p>
        </div>

        {vendor.documents.length === 0 ? (
          <p className="mt-5 text-sm text-muted-foreground">{t("admin.noDocumentsUploaded")}</p>
        ) : (
          <ul className="mt-5 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {vendor.documents.map((document) => (
              <DocumentCard
                key={document.id}
                document={document}
                documentLabel={t(`studio.onboarding.documentTypes.${document.type}`)}
                statusLabel={t(DOCUMENT_STATUS_LABEL_KEYS[document.status])}
                openLabel={t("delivery.identity.openPdf")}
                viewLabel={t("delivery.common.view")}
                decisionLabel={t("delivery.common.decision")}
                noteLabel={t("delivery.identity.noteLabel")}
                recordLabel={t("delivery.identity.recordDecision")}
                savingLabel={t("delivery.common.saving")}
                approvedLabel={t("delivery.statuses.document.APPROVED")}
                rejectedLabel={t("delivery.statuses.document.REJECTED")}
                resubmissionLabel={t("delivery.admin.resubmission")}
                formatDate={formatDate}
              />
            ))}
          </ul>
        )}
      </section>

      {vendor.status === "PENDING" ? (
        <section className="mt-5 rounded-xl border border-border bg-surface p-5 sm:p-7">
          <h2 className="font-display text-xl font-medium tracking-[-0.02em]">
            {t("admin.decisionHeading")}
          </h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
            {t("admin.decisionIntro")}
          </p>
          <VendorReviewActions
            vendorId={vendor.id}
            documents={review.onFile}
            approvalBlocked={review.canApprove ? null : review.reason}
          />
        </section>
      ) : (
        <section className="mt-5 rounded-xl border border-border bg-surface p-5 text-sm sm:p-7">
          <p className="text-muted-foreground">
            {vendor.reviewedAt
              ? t("admin.reviewedOn", { date: formatDate(vendor.reviewedAt) })
              : t("admin.reviewed")}
          </p>
          {vendor.reviewNote ? (
            <p className="mt-2 max-w-3xl leading-6">
              <span className="text-muted-foreground">{t("admin.noteLabel")} </span>
              {vendor.reviewNote}
            </p>
          ) : null}
        </section>
      )}

      {vendor.appealedAt && vendor.appealReason ? (
        <section className="mt-5 rounded-xl border border-border bg-surface p-5 sm:p-7">
          <p className="eyebrow text-muted-foreground">{t("admin.applicantAppeal")}</p>
          <p className="mt-2 max-w-3xl text-sm leading-6 whitespace-pre-line">
            {vendor.appealReason}
          </p>
          <p className="mt-3 text-xs text-muted-foreground">
            {t("admin.appealSubmittedOn", { date: formatDate(vendor.appealedAt) })}
            {vendor.appealReviewedAt
              ? ` · ${formatDate(vendor.appealReviewedAt)}${vendor.appealReviewNote ? ` · ${vendor.appealReviewNote}` : ""}`
              : ""}
          </p>
        </section>
      ) : null}
    </PageShell>
  );
}

function DetailCard({
  title,
  icon: Icon,
  children,
}: {
  title: string;
  icon: LucideIcon;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-border bg-surface p-5 sm:p-7">
      <div className="flex items-center gap-2.5">
        <span className="grid size-8 place-items-center rounded-md bg-surface-muted text-muted-foreground">
          <Icon className="size-4" aria-hidden="true" />
        </span>
        <h2 className="font-display text-lg font-medium tracking-[-0.01em]">{title}</h2>
      </div>
      <dl className="mt-4 space-y-3">{children}</dl>
    </section>
  );
}

function Row({
  label,
  value,
  multiline = false,
  dir,
}: {
  label: string;
  value: string;
  multiline?: boolean;
  dir?: "ltr" | "rtl";
}) {
  return (
    <div>
      <dt className="eyebrow text-muted-foreground">{label}</dt>
      <dd
        dir={dir}
        className={`mt-1 text-sm ${multiline ? "leading-6 whitespace-pre-line" : "font-medium"}`}
      >
        {value || "—"}
      </dd>
    </div>
  );
}

/**
 * One identity document. Images come from `/api/vendor/documents/<id>`, which is authorized
 * per request and sent with `no-store`, so a face photo never lands in a shared cache.
 */
function DocumentCard({
  document,
  documentLabel,
  statusLabel,
  openLabel,
  viewLabel,
  decisionLabel,
  noteLabel,
  recordLabel,
  savingLabel,
  approvedLabel,
  rejectedLabel,
  resubmissionLabel,
  formatDate,
}: {
  document: VendorDocumentSummary;
  documentLabel: string;
  statusLabel: string;
  openLabel: string;
  viewLabel: string;
  decisionLabel: string;
  noteLabel: string;
  recordLabel: string;
  savingLabel: string;
  approvedLabel: string;
  rejectedLabel: string;
  resubmissionLabel: string;
  formatDate: (value: Date) => string;
}) {
  const href = `/api/vendor/documents/${document.id}`;

  return (
    <li className="rounded-lg border border-border bg-background p-3.5">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 truncate text-sm font-medium">{documentLabel}</p>
        <Badge tone={documentStatusTone(document.status)} className="shrink-0">
          {statusLabel}
        </Badge>
      </div>

      <p className="mt-1 text-[0.6875rem] text-muted-foreground">
        {formatDate(document.createdAt)} · {Math.ceil(document.byteSize / 1024)} KB
      </p>

      {document.contentType === "application/pdf" ? (
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          className="mt-3 block rounded-lg border border-dashed border-border px-3 py-7 text-center text-xs font-medium text-accent underline-offset-4 hover:underline"
        >
          {openLabel}
        </a>
      ) : (
        /* eslint-disable-next-line @next/next/no-img-element -- the private document route is not optimizable by next/image */
        <img
          src={href}
          alt={documentLabel}
          loading="lazy"
          className="mt-3 max-h-64 w-full rounded-lg border border-border bg-surface object-contain"
        />
      )}

      {document.reviewNote ? (
        <p className="mt-2 text-[0.6875rem] leading-5 text-muted-foreground">
          {document.reviewNote}
        </p>
      ) : null}

      {document.status === "PENDING" ? (
        <ActionForm
          action={reviewVendorDocumentAction}
          submitLabel={recordLabel}
          pendingLabel={savingLabel}
          className="mt-3 border-t border-border pt-3"
        >
          <input type="hidden" name="documentId" value={document.id} />
          <Field label={decisionLabel} htmlFor={`doc-${document.id}`}>
            <Select id={`doc-${document.id}`} name="decision" required defaultValue="APPROVED">
              <option value="APPROVED">{approvedLabel}</option>
              <option value="REJECTED">{rejectedLabel}</option>
              <option value="RESUBMISSION_REQUIRED">{resubmissionLabel}</option>
            </Select>
          </Field>
          <Field label={noteLabel} htmlFor={`doc-${document.id}-note`}>
            <Input id={`doc-${document.id}-note`} name="note" maxLength={500} />
          </Field>
        </ActionForm>
      ) : (
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          className="mt-3 inline-block text-[0.6875rem] font-medium text-accent underline-offset-4 hover:underline"
        >
          {viewLabel}
        </a>
      )}
    </li>
  );
}

async function ReviewSkeleton() {
  const { t } = await getServerI18n();

  return (
    <div role="status" aria-label={t("common.loading")} className="px-4 py-8 sm:px-6 lg:px-8">
      <Skeleton className="h-4 w-32" />
      <Skeleton className="mt-5 h-10 w-72 max-w-full" />
      <div className="mt-6 grid gap-5 lg:grid-cols-2">
        <Skeleton className="h-72 w-full rounded-xl" />
        <Skeleton className="h-72 w-full rounded-xl" />
      </div>
      <Skeleton className="mt-5 h-96 w-full rounded-xl" />
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
