import type { Metadata } from "next";
import { Building2, Eye, Lock, MapPin, Store, Tags } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { StudioPageHead } from "@/components/vendor/studio-page-head";
import { StudioPanel } from "@/components/vendor/studio-panel";
import { VendorStatusBadge } from "@/components/vendors/vendor-status-badge";
import { getVendorForOwner } from "@/features/vendors/queries";
import { studioShopStatus } from "@/features/vendors/studio-trading-status";
import { getServerI18n } from "@/i18n/server";
import { initialsFor } from "@/lib/utils/initials";
import { requireVendorStudioRead } from "@/server/auth/guards";
import { cn } from "@/lib/utils/cn";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("studio.shop.title"),
    description: t("studio.shop.intro"),
    robots: { index: false, follow: false },
  };
}

export const instant = false;

/** The three papers a shop's identity is proved with, and the column each one lives in. */
const DOCUMENT_FIELDS = [
  { labelKey: "studio.shop.documentNida", field: "nidaKey" },
  { labelKey: "studio.shop.documentLicence", field: "businessLicenceKey" },
  { labelKey: "studio.shop.documentCert", field: "registrationCertKey" },
] as const satisfies readonly {
  labelKey: string;
  field: "nidaKey" | "businessLicenceKey" | "registrationCertKey";
}[];

export default function StudioShopProfilePage() {
  return (
    <Suspense fallback={<ShopSkeleton />}>
      <ShopContent />
    </Suspense>
  );
}

/**
 * The shop as a buyer meets it, and the paperwork behind it — in one place, split by who can see what.
 *
 * Nothing here edits anything: the fields belong to the company, shop and verification forms under
 * Settings, and duplicating those inputs here would give a seller two places to change one fact. What this
 * page answers is the question a seller actually has when they reach it — "what am I showing?" — so the
 * public identity, the trading state, and the private records are three separate panels with the edit route
 * named inside each one.
 */
async function ShopContent() {
  const [{ t, formatDate: fmtDate }, { actor }] = await Promise.all([
    getServerI18n(),
    requireVendorStudioRead("/vendor/shop"),
  ]);
  const vendor = await getVendorForOwner(actor.id);

  if (!vendor) {
    return (
      <>
        <StudioPageHead title={t("studio.shop.title")} description={t("studio.shop.intro")} />
        <EmptyState
          icon={<Store className="size-5" aria-hidden="true" />}
          title={t("studio.shop.noneTitle")}
          description={t("studio.shop.noneBody")}
        >
          <Link
            href="/vendor/onboarding"
            className="inline-flex min-h-10 items-center rounded-md bg-accent px-4 text-sm font-medium transition-colors hover:bg-accent/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            {t("studio.shop.startOnboarding")}
          </Link>
        </EmptyState>
      </>
    );
  }

  const status = studioShopStatus(vendor);
  const monogram = vendor.monogram ?? initialsFor(vendor.name);
  const departments = vendor.departments
    .map((department) => department.category?.name)
    .filter((name): name is string => Boolean(name));
  const where =
    vendor.location?.trim() || [vendor.street, vendor.city].filter(Boolean).join(", ") || null;
  const story = vendor.story?.trim() || vendor.description?.trim() || null;
  const onMaps = vendor.latitude !== null && vendor.longitude !== null;

  return (
    <>
      <StudioPageHead
        title={t("studio.shop.title")}
        description={t("studio.shop.intro")}
        note={t(`studio.shopStateBody.${status.state}`)}
        action={
          vendor.slug ? (
            <Link
              href={`/vendors/${vendor.slug}`}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
            >
              <Eye className="size-4" aria-hidden="true" />
              {t("studio.viewStorefront")}
            </Link>
          ) : null
        }
      />

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <StudioPanel
            id="shop-identity-heading"
            eyebrow={t("studio.shop.identityEyebrow")}
            title={t("studio.shop.identityTitle")}
            action={<EditLink href="/vendor/settings" label={t("studio.shop.editIdentity")} />}
          >
            <div className="flex items-start gap-4">
              <span
                aria-hidden="true"
                className="grid size-16 shrink-0 place-items-center rounded-xl bg-primary font-display text-xl font-semibold text-primary-foreground"
              >
                {monogram}
              </span>
              <div className="min-w-0">
                <p className="font-display text-lg leading-7 font-semibold tracking-[-0.02em]">
                  {vendor.name}
                </p>
                <p className="mt-1 font-mono text-[0.6875rem] text-muted-foreground">
                  {vendor.slug ? `/vendors/${vendor.slug}` : t("studio.shop.noSlugYet")}
                </p>
                <div className="mt-2">
                  <VendorStatusBadge status={vendor.status} />
                </div>
              </div>
            </div>

            <dl className="mt-5 space-y-4 border-t border-border pt-4 text-[0.8125rem]">
              <Field label={t("studio.shop.story")} icon={<Store className="size-3.5" />}>
                {story ?? <Unset label={t("studio.shop.storyUnset")} />}
              </Field>
              <Field label={t("studio.shop.departments")} icon={<Tags className="size-3.5" />}>
                {departments.length > 0 ? (
                  <span className="flex flex-wrap gap-1.5">
                    {departments.map((name) => (
                      <span
                        key={name}
                        className="rounded-full border border-border bg-background px-2.5 py-1 text-[0.6875rem]"
                      >
                        {name}
                      </span>
                    ))}
                  </span>
                ) : (
                  <Unset label={t("studio.shop.departmentsUnset")} />
                )}
              </Field>
              <Field label={t("studio.shop.where")} icon={<MapPin className="size-3.5" />}>
                {where ? (
                  <span>
                    {where}
                    {!onMaps ? (
                      <span className="mt-1 block text-[0.6875rem] text-muted-foreground">
                        {t("studio.shop.notOnMaps")}
                      </span>
                    ) : null}
                  </span>
                ) : (
                  <Unset label={t("studio.shop.whereUnset")} />
                )}
              </Field>
              {vendor.discipline?.trim() ? (
                <Field label={t("studio.shop.discipline")}>{vendor.discipline.trim()}</Field>
              ) : null}
            </dl>
          </StudioPanel>

          <StudioPanel
            id="shop-records-heading"
            eyebrow={t("studio.shop.recordsEyebrow")}
            title={t("studio.shop.recordsTitle")}
            action={<EditLink href="/vendor/settings" label={t("studio.shop.editRecords")} />}
          >
            <p className="mb-4 flex items-start gap-2 rounded-lg border border-border bg-background/60 px-3 py-2.5 text-[0.6875rem] leading-5 text-muted-foreground">
              <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              {t("studio.shop.recordsPrivate")}
            </p>
            <dl className="grid gap-4 text-[0.8125rem] sm:grid-cols-2">
              <Field label={t("studio.shop.company")} icon={<Building2 className="size-3.5" />}>
                {vendor.companyName?.trim() || <Unset label={t("studio.shop.notSet")} />}
              </Field>
              <Field label={t("studio.shop.businessType")}>
                {vendor.businessType?.replace(/_/g, " ").toLowerCase() || (
                  <Unset label={t("studio.shop.notSet")} />
                )}
              </Field>
              <Field label={t("studio.shop.contactPhone")}>
                {vendor.contactPhone?.trim() || <Unset label={t("studio.shop.notSet")} />}
              </Field>
              <Field label={t("studio.shop.verifiedAt")}>
                {vendor.verifiedAt ? (
                  fmtDate(vendor.verifiedAt)
                ) : (
                  <Unset label={t("studio.shop.notVerified")} />
                )}
              </Field>
            </dl>
          </StudioPanel>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <StudioPanel
            id="shop-status-heading"
            eyebrow={t("studio.shop.statusEyebrow")}
            title={t("studio.shop.statusTitle")}
          >
            <p className="font-display text-[1.0625rem] leading-7 font-semibold tracking-[-0.02em]">
              {t(`studio.shopState.${status.state}`)}
            </p>
            <p className="mt-1.5 text-[0.8125rem] leading-5 text-muted-foreground">
              {t(`studio.shopStateBody.${status.state}`)}
            </p>
            {status.href ? (
              <Link
                href={status.href}
                className="mt-4 inline-flex min-h-10 items-center rounded-md border border-border bg-background px-3.5 text-[0.8125rem] font-medium transition-colors hover:border-border-strong focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                {status.state === "open"
                  ? t("studio.shop.openVerification")
                  : t("studio.shop.resolveStatus")}
              </Link>
            ) : null}
            <dl className="mt-5 space-y-2.5 border-t border-border pt-4 text-[0.75rem]">
              <Step
                label={t("studio.shop.stepCompany")}
                done={Boolean(vendor.companyCompletedAt)}
                doneLabel={t("studio.shop.stepDone")}
                pendingLabel={t("studio.shop.stepPending")}
              />
              <Step
                label={t("studio.shop.stepShop")}
                done={Boolean(vendor.shopCompletedAt)}
                doneLabel={t("studio.shop.stepDone")}
                pendingLabel={t("studio.shop.stepPending")}
              />
              <Step
                label={t("studio.shop.stepVerification")}
                done={vendor.verificationStatus === "APPROVED"}
                doneLabel={t("studio.shop.stepDone")}
                pendingLabel={t("studio.shop.stepPending")}
              />
            </dl>
          </StudioPanel>

          <StudioPanel
            id="shop-documents-heading"
            eyebrow={t("studio.shop.documentsEyebrow")}
            title={t("studio.shop.documentsTitle")}
            bodyClassName="p-0"
          >
            <ul className="divide-y divide-border">
              {DOCUMENT_FIELDS.map((document) => (
                <DocumentRow
                  key={document.labelKey}
                  label={t(document.labelKey)}
                  present={Boolean(vendor[document.field])}
                  presentLabel={t("studio.shop.documentOnFile")}
                  missingLabel={t("studio.shop.documentMissing")}
                />
              ))}
            </ul>
          </StudioPanel>
        </div>
      </div>
    </>
  );
}

function EditLink({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      className="rounded-sm text-xs font-medium text-accent underline-offset-4 transition-colors hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      {label}
    </Link>
  );
}

function Field({
  label,
  children,
  icon,
}: {
  label: string;
  children: React.ReactNode;
  icon?: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="flex items-center gap-1.5 text-[0.625rem] tracking-[0.06em] text-muted-foreground uppercase">
        {icon ? <span aria-hidden="true">{icon}</span> : null}
        {label}
      </dt>
      <dd className="mt-1.5 leading-5 break-words">{children}</dd>
    </div>
  );
}

function Unset({ label }: { label: string }) {
  return <span className="text-muted-foreground italic">{label}</span>;
}

function Step({
  label,
  done,
  doneLabel,
  pendingLabel,
}: {
  label: string;
  done: boolean;
  doneLabel: string;
  pendingLabel: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="min-w-0 text-muted-foreground">{label}</span>
      <span
        className={cn("font-mono text-[0.625rem]", done ? "text-success" : "text-muted-foreground")}
      >
        {done ? doneLabel : pendingLabel}
      </span>
    </div>
  );
}

function DocumentRow({
  label,
  present,
  presentLabel,
  missingLabel,
}: {
  label: string;
  present: boolean;
  presentLabel: string;
  missingLabel: string;
}) {
  return (
    <li className="flex items-center justify-between gap-3 px-4 py-3 text-[0.8125rem]">
      <span className="min-w-0">{label}</span>
      <span
        className={cn(
          "font-mono text-[0.625rem]",
          present ? "text-success" : "text-muted-foreground",
        )}
      >
        {present ? presentLabel : missingLabel}
      </span>
    </li>
  );
}

async function ShopSkeleton() {
  const { t } = await getServerI18n();

  return (
    <div role="status" aria-label={t("common.loading")}>
      <Skeleton className="h-7 w-40" />
      <Skeleton className="mt-5 h-64 w-full rounded-xl" />
      <Skeleton className="mt-4 h-48 w-full rounded-xl" />
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}
