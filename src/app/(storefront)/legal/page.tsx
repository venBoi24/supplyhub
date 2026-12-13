import type { Metadata } from "next";
import { FileText, Hourglass } from "lucide-react";
import Link from "next/link";

import { fingerprintLabel, legalDocuments, upcomingLegalDocuments } from "@/content/legal/registry";
import { PageShell } from "@/components/storefront/page-shell";
import { Notice } from "@/components/ui/notice";
import { getServerI18n } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("legal.centerMetaTitle"),
    description: t("legal.centerMetaDescription"),
    alternates: { canonical: "/legal" },
  };
}

const ROLE_LABEL_KEYS = {
  BUYER: "legal.roleBuyer",
  SELLER: "legal.roleSeller",
  SELLER_MANAGED_AGENT: "legal.roleSellerManagedAgent",
  INDEPENDENT_AGENT: "legal.roleIndependentAgent",
} as const;

export default async function LegalCenterPage() {
  const { t, formatDate } = await getServerI18n();
  // The banner states the pack's approval state instead of assuming it: once counsel publishes a
  // document, a blanket "every document below is a draft" would be a false statement on the page that
  // people rely on to know what governs them.
  const draftCount = legalDocuments.filter((document) => document.status !== "PUBLISHED").length;
  const allDrafts = draftCount === legalDocuments.length;

  return (
    <PageShell className="py-8 sm:py-10 lg:py-14">
      <header className="max-w-3xl">
        <p className="eyebrow text-muted-foreground">{t("legal.eyebrow")}</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">
          {t("legal.centerHeading")}
        </h1>
        <p className="mt-3 text-base leading-7 text-muted-foreground">{t("legal.centerIntro")}</p>
      </header>

      {draftCount > 0 ? (
        <div className="mt-6 max-w-3xl">
          <Notice tone="warning">
            <p className="font-medium">
              {allDrafts ? t("legal.draftNoticeTitle") : t("legal.centerMixedTitle")}
            </p>
            <p className="mt-1 leading-6">
              {allDrafts
                ? t("legal.centerDraftBody")
                : t("legal.centerMixedBody", { count: String(draftCount) })}
            </p>
            {allDrafts ? (
              <p className="mt-1 leading-6 text-clay">{t("legal.reviewStatus")}</p>
            ) : null}
          </Notice>
        </div>
      ) : null}

      <section id="available" aria-labelledby="available-heading" className="mt-10 scroll-mt-28">
        <h2 id="available-heading" className="text-xl font-semibold tracking-tight">
          {t("legal.availableHeading", { count: legalDocuments.length })}
        </h2>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">
          {t("legal.availableIntro")}
        </p>

        <ul className="mt-5 grid gap-4 sm:grid-cols-2">
          {legalDocuments.map((document) => {
            const isDraft = document.status !== "PUBLISHED";
            const statusLabel = isDraft ? t("legal.statusDraft") : t("legal.statusPublished");

            return (
              <li key={document.slug}>
                <Link
                  href={`/legal/${document.slug}`}
                  className="flex h-full flex-col rounded-xl border border-border bg-surface p-5 transition-colors hover:border-border-strong focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
                >
                  <span
                    className={`inline-flex items-center gap-2 text-xs font-medium ${
                      isDraft ? "text-clay" : "text-success"
                    }`}
                  >
                    <FileText className="size-4 shrink-0" aria-hidden="true" />
                    {statusLabel}
                  </span>
                  <span className="mt-2 text-lg leading-7 font-semibold">{document.title}</span>
                  <span className="mt-2 text-sm leading-6 text-muted-foreground">
                    {document.summary}
                  </span>
                  <span className="mt-4 flex flex-wrap gap-x-2 gap-y-1 text-xs text-muted-foreground">
                    {document.appliesTo.map((role) => (
                      <span
                        key={role}
                        className="rounded-full border border-border bg-surface-muted px-2 py-0.5"
                      >
                        {t(ROLE_LABEL_KEYS[role])}
                      </span>
                    ))}
                  </span>
                  <span className="mt-4 flex flex-wrap gap-x-4 gap-y-1 border-t border-border pt-3 font-mono text-[0.7rem] text-muted-foreground">
                    <span>
                      {t("legal.status")} {statusLabel}
                    </span>
                    <span>
                      {t("legal.availability")} {t("legal.availableNow")}
                    </span>
                    <span>
                      {t("legal.version")} v{document.version}
                    </span>
                    <span>
                      {t("legal.prepared")}{" "}
                      {formatDate(document.preparedOn, { dateStyle: "medium" })}
                    </span>
                    <span className="break-all">
                      {t("legal.fingerprint")} {fingerprintLabel(document.fingerprint)}
                    </span>
                    <span>
                      {t("legal.language")} {t("legal.languageEnglishPending")}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      <section id="pending" aria-labelledby="pending-heading" className="mt-12 scroll-mt-28">
        <h2 id="pending-heading" className="text-xl font-semibold tracking-tight">
          {t("legal.pendingHeading", { count: upcomingLegalDocuments.length })}
        </h2>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">
          {t("legal.pendingIntro")}
        </p>
        {/* The names of undrafted documents are content decisions, not interface strings, so a reader
            in another language is told the list is still English rather than shown a half-translation. */}
        <p className="mt-1.5 max-w-3xl text-xs leading-5 text-clay">
          {t("legal.pendingEnglishNote")}
        </p>

        <ul className="mt-5 grid gap-3 sm:grid-cols-2">
          {upcomingLegalDocuments.map((document) => (
            <li
              key={document.code}
              className="rounded-xl border border-dashed border-border bg-surface-muted/60 p-4"
            >
              <div className="flex items-start gap-3">
                <Hourglass
                  className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="text-sm font-semibold">{document.title}</p>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">{document.blocker}</p>
                  <p className="mt-2 font-mono text-[0.7rem] text-muted-foreground">
                    {document.source}
                  </p>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <p className="mt-10 max-w-3xl text-xs leading-5 text-muted-foreground">
        {t("legal.englishOnlyBody")}
      </p>
    </PageShell>
  );
}

export const instant = false;
