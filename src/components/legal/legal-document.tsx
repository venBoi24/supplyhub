import Link from "next/link";

import { Notice } from "@/components/ui/notice";
import { fingerprintLabel, relatedLegalDocuments } from "@/content/legal/registry";
import type { PublishedLegalDocument } from "@/content/legal/registry";
import type { LegalActorRole } from "@/content/legal/types";
import { getServerI18n } from "@/i18n/server";

import { LegalPendingNote } from "./legal-pending-note";

const ROLE_LABEL_KEYS: Record<LegalActorRole, string> = {
  BUYER: "legal.roleBuyer",
  SELLER: "legal.roleSeller",
  SELLER_MANAGED_AGENT: "legal.roleSellerManagedAgent",
  INDEPENDENT_AGENT: "legal.roleIndependentAgent",
};

function MetaRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[0.6875rem] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
        {label}
      </dt>
      <dd className="mt-1 text-sm leading-6 break-words text-foreground">{children}</dd>
    </div>
  );
}

/**
 * One framework section, rendered as readable long-form text.
 *
 * The status strip and the notices above the body follow `legalDocument.status` rather than assuming it:
 * while a document is a draft it must never read as in effect, and once it is published it must never
 * still carry the working-draft warning. The fingerprint is shown because it is part of the evidence an
 * acceptance record stores.
 */
export async function LegalDocumentView({
  legalDocument,
}: {
  legalDocument: PublishedLegalDocument;
}) {
  const { t, formatDate } = await getServerI18n();
  const { body } = legalDocument;
  const related = relatedLegalDocuments(legalDocument);
  const isDraft = legalDocument.status !== "PUBLISHED";

  return (
    <article
      data-legal-document={legalDocument.slug}
      data-legal-status={legalDocument.status}
      className="overflow-hidden rounded-xl border border-border bg-surface px-5 py-7 sm:px-8 sm:py-10"
    >
      <p className="eyebrow text-muted-foreground">{t("legal.eyebrow")}</p>
      <h1 className="mt-3 font-display text-2xl tracking-[-0.03em] text-balance sm:text-3xl">
        {legalDocument.title}
      </h1>
      <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">
        {legalDocument.summary}
      </p>

      <dl className="mt-7 grid gap-x-8 gap-y-4 rounded-lg border border-border bg-surface-muted px-4 py-4 sm:grid-cols-2 lg:grid-cols-3">
        <MetaRow label={t("legal.status")}>
          <span className={isDraft ? "font-medium text-clay" : "font-medium text-success"}>
            {isDraft ? t("legal.statusDraft") : t("legal.statusPublished")}
          </span>
        </MetaRow>
        <MetaRow label={t("legal.version")}>{legalDocument.version}</MetaRow>
        <MetaRow label={t("legal.language")}>{t("legal.languageEnglishPending")}</MetaRow>
        <MetaRow label={t("legal.prepared")}>
          {formatDate(legalDocument.preparedOn, { dateStyle: "long" })}
        </MetaRow>
        <MetaRow label={t("legal.effective")}>
          {legalDocument.effectiveFrom
            ? formatDate(legalDocument.effectiveFrom, { dateStyle: "long" })
            : t("legal.effectivePending")}
        </MetaRow>
        <MetaRow label={t("legal.source")}>{legalDocument.source}</MetaRow>
        <MetaRow label={t("legal.appliesTo")}>
          {legalDocument.appliesTo.map((role) => t(ROLE_LABEL_KEYS[role])).join(", ")}
        </MetaRow>
        <MetaRow label={t("legal.fingerprint")}>
          <code className="font-mono text-[0.8125rem] break-all">
            {fingerprintLabel(legalDocument.fingerprint)}
          </code>
        </MetaRow>
      </dl>

      <div className="mt-7 space-y-3">
        {isDraft ? (
          <Notice tone="warning">
            <p className="font-semibold">{t("legal.draftNoticeTitle")}</p>
            <p className="mt-1 text-[0.8125rem] leading-6">{t("legal.draftNoticeBody")}</p>
            <p className="mt-1 text-[0.8125rem] leading-6 text-clay">{t("legal.reviewStatus")}</p>
          </Notice>
        ) : (
          <Notice tone="success">
            <p className="font-semibold">{t("legal.publishedNoticeTitle")}</p>
            <p className="mt-1 text-[0.8125rem] leading-6">{t("legal.publishedNoticeBody")}</p>
          </Notice>
        )}
        <Notice tone="info">
          <p className="font-semibold">{t("legal.englishOnlyTitle")}</p>
          <p className="mt-1 text-[0.8125rem] leading-6">{t("legal.englishOnlyBody")}</p>
        </Notice>
      </div>

      <div className="mt-8 max-w-2xl space-y-4">
        {body.preamble.map((paragraph) => (
          <p key={paragraph} className="text-[0.9375rem] leading-7 text-foreground">
            {paragraph}
          </p>
        ))}
      </div>

      {body.definitions ? (
        <section id="definitions" className="mt-9 scroll-mt-28">
          <h2 className="font-display text-lg tracking-[-0.02em]">{t("legal.definitions")}</h2>
          <dl className="mt-3 divide-y divide-border border-y border-border">
            {body.definitions.map(({ term, meaning }) => (
              <div key={term} className="py-3">
                <dt className="text-sm font-semibold text-foreground">{term}</dt>
                <dd className="mt-1 max-w-2xl text-[0.875rem] leading-6 text-muted-foreground">
                  {meaning}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}

      {body.sections.map((section) => (
        <section key={section.id} id={section.id} className="mt-9 scroll-mt-28">
          <h2 className="font-display text-lg tracking-[-0.02em] text-balance">
            <span className="me-1.5 text-muted-foreground tabular-nums">{section.number}.</span>
            {section.title}
          </h2>

          {section.paragraphs?.map((paragraph) => (
            <p
              key={paragraph}
              className="mt-3 max-w-2xl text-[0.9375rem] leading-7 text-foreground"
            >
              {paragraph}
            </p>
          ))}

          {section.bullets ? (
            <ul className="mt-3 max-w-2xl list-disc space-y-2 ps-5 text-[0.9375rem] leading-7 text-foreground marker:text-muted-foreground">
              {section.bullets.map((bullet) => (
                <li key={bullet}>{bullet}</li>
              ))}
            </ul>
          ) : null}

          {section.pending ? <LegalPendingNote items={section.pending} /> : null}
        </section>
      ))}

      <div className="mt-10 border-t border-border pt-6">
        {related.length > 0 ? (
          <nav data-legal-related aria-label={t("legal.relatedTitle")} className="max-w-2xl">
            <p className="eyebrow text-muted-foreground">{t("legal.relatedTitle")}</p>
            <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
              {related.map((relatedDocument) => (
                <li key={relatedDocument.slug}>
                  <Link
                    href={`/legal/${relatedDocument.slug}`}
                    className="rounded text-sm text-accent underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    {t(relatedDocument.labelKey)}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}

        <p className="mt-5 text-xs leading-5 text-muted-foreground">{t("legal.fingerprintNote")}</p>
        <Link
          href="/legal"
          className="mt-3 inline-flex w-fit rounded-md text-sm text-accent underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none"
        >
          {t("legal.backToCenter")}
        </Link>
      </div>
    </article>
  );
}
