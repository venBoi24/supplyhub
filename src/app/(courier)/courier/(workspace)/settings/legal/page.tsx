import type { Metadata } from "next";
import { FileText, Scale } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import {
  CourierBackLink,
  CourierPageHeader,
  CourierPanel,
  CourierPanelHeading,
} from "@/components/delivery/courier-ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import { legalDocuments } from "@/content/legal/registry";
import { getServerI18n } from "@/i18n/server";
import { requireApprovedCourier } from "@/server/auth/guards";

/** The documents that govern someone delivering parcels, whichever way they joined SupplyHub. */
const COURIER_APPLICABLE_ROLES = ["INDEPENDENT_AGENT", "SELLER_MANAGED_AGENT"] as const;

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.courierApp.settingsLegal.title"),
    description: t("delivery.courierApp.settingsLegal.description"),
    robots: { index: false, follow: false },
  };
}

export default function CourierSettingsLegalPage() {
  return (
    <Suspense fallback={<LegalSkeleton />}>
      <LegalContent />
    </Suspense>
  );
}

async function LegalContent() {
  const [{ t, formatDate }] = await Promise.all([
    getServerI18n(),
    requireApprovedCourier("/courier/settings/legal"),
  ]);

  const ns = "delivery.courierApp.settingsLegal";
  const documents = legalDocuments.filter((document) =>
    document.appliesTo.some((role) =>
      (COURIER_APPLICABLE_ROLES as readonly string[]).includes(role),
    ),
  );
  const draftCount = documents.filter((document) => document.status !== "PUBLISHED").length;

  return (
    <>
      <CourierBackLink
        href="/courier/settings"
        label={t("delivery.courierApp.settings.backSettings")}
      />
      <CourierPageHeader
        eyebrow={t("delivery.courierApp.settings.title")}
        title={t(`${ns}.title`)}
        description={t(`${ns}.description`)}
        action={
          <Button asChild variant="secondary" size="sm">
            <Link href="/legal">{t("delivery.courierApp.settings.legalAll")}</Link>
          </Button>
        }
      />

      {draftCount > 0 ? (
        <Notice tone="warning" className="mb-4">
          {t("legal.centerDraftBody")}
        </Notice>
      ) : null}

      <CourierPanel className="overflow-hidden">
        <CourierPanelHeading
          icon={Scale}
          title={t(`${ns}.panelTitle`)}
          meta={
            <span className="text-xs text-muted-foreground tabular-nums">{documents.length}</span>
          }
        />
        <ul className="divide-y divide-border/60">
          {documents.map((document) => {
            const isDraft = document.status !== "PUBLISHED";
            return (
              <li key={document.slug}>
                <Link
                  href={`/legal/${document.slug}`}
                  className="group flex items-start gap-3 p-4 transition-colors hover:bg-surface-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset sm:px-5"
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-border/70 bg-surface-muted/70 text-accent">
                    <FileText className="size-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-semibold">{document.title}</span>
                    <span className="mt-1 block text-[0.6875rem] leading-4 text-muted-foreground">
                      {document.summary}
                    </span>
                    <span className="mt-1.5 block font-mono text-[0.6875rem] text-muted-foreground tabular-nums">
                      {`${t("legal.version")} v${document.version} · ${t("legal.prepared")} ${formatDate(document.preparedOn, { dateStyle: "medium" })}`}
                    </span>
                  </span>
                  <Badge tone={isDraft ? "clay" : "success"}>
                    {isDraft ? t("legal.statusDraft") : t("legal.statusPublished")}
                  </Badge>
                </Link>
              </li>
            );
          })}
        </ul>
      </CourierPanel>

      <p className="mt-4 text-[0.6875rem] leading-4 text-muted-foreground">
        {t("legal.englishOnlyBody")}
      </p>
    </>
  );
}

function LegalSkeleton() {
  return (
    <div role="status" aria-label="Loading">
      <Skeleton className="h-4 w-28" />
      <Skeleton className="mt-4 h-8 w-56" />
      <Skeleton className="mt-5 h-80 w-full rounded-2xl" />
      <span className="sr-only">Loading…</span>
    </div>
  );
}

export const instant = false;
