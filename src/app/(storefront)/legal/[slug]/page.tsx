import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { LegalDocumentView } from "@/components/legal/legal-document";
import { LegalToc } from "@/components/legal/legal-toc";
import { PageShell } from "@/components/storefront/page-shell";
import { findLegalDocument } from "@/content/legal/registry";
import { getServerI18n } from "@/i18n/server";

export async function generateMetadata({ params }: PageProps<"/legal/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const { t } = await getServerI18n();
  const legalDocument = findLegalDocument(slug);

  if (!legalDocument) {
    return { title: t("legal.centerMetaTitle"), robots: { index: false } };
  }

  return {
    title: legalDocument.title,
    description: legalDocument.summary,
    alternates: { canonical: `/legal/${legalDocument.slug}` },
    // Nothing here is a published, effective document, so none of it belongs in a search index.
    robots: { index: false, follow: false },
  };
}

export default async function LegalDocumentPage({ params }: PageProps<"/legal/[slug]">) {
  const { slug } = await params;
  const legalDocument = findLegalDocument(slug);
  if (!legalDocument) notFound();

  return (
    <PageShell className="py-8 sm:py-10 lg:py-14">
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
        {/* Below the desktop breakpoint the clauses are read in order, so the contents rail stands
            down rather than pushing the draft banner and the text below the fold. */}
        <div className="hidden lg:block">
          <LegalToc
            hasDefinitions={Boolean(legalDocument.body.definitions)}
            sections={legalDocument.body.sections}
          />
        </div>
        <LegalDocumentView legalDocument={legalDocument} />
      </div>
    </PageShell>
  );
}

export const instant = false;
