import type { Metadata } from "next";
import { ArrowLeft, IdCard, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { ActionForm } from "@/components/delivery/action-form";
import { Badge } from "@/components/ui/badge";
import { Field, Textarea } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import { confirmDriverDetailsAction, updateDriverDetailsAction } from "@/features/delivery/actions";
import { DOCUMENT_STATUS_LABEL_KEYS, documentStatusTone } from "@/features/delivery/status";
import { getCourierProfileByUser } from "@/server/delivery/queries";
import { requireCourier } from "@/server/auth/guards";
import { getServerI18n } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.details.title"),
    description: t("delivery.details.intro"),
    robots: { index: false, follow: false },
  };
}

export default function CourierDetailsPage() {
  return (
    <Suspense fallback={<DetailsSkeleton />}>
      <CourierDetailsContent />
    </Suspense>
  );
}

async function CourierDetailsContent() {
  const [{ t, formatDate }, { actor }] = await Promise.all([
    getServerI18n(),
    requireCourier("/courier/details"),
  ]);
  const profile = await getCourierProfileByUser(actor.id);

  if (!profile) {
    return (
      <Notice tone="warning">
        {t("delivery.courier.missingProfileBody")}{" "}
        <Link href="/courier" className="font-semibold underline">
          {t("delivery.courier.title")}
        </Link>
      </Notice>
    );
  }

  const application = profile.applications[0] ?? null;
  const documents = application?.documents ?? [];
  const sellerName = profile.vendor?.companyName || profile.vendor?.name || null;

  return (
    <>
      <Link
        href="/courier"
        className="mb-4 inline-flex items-center gap-1.5 rounded-sm text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none"
      >
        <ArrowLeft className="size-3.5" aria-hidden="true" />
        {t("delivery.courier.title")}
      </Link>

      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] text-balance sm:text-[1.75rem]">
            {t("delivery.details.title")}
          </h1>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground sm:text-[0.8125rem]">
            {t("delivery.details.intro")}
          </p>
          {sellerName ? (
            <p className="mt-2 text-xs font-medium text-muted-foreground">
              {t("delivery.details.sellerFor", { seller: sellerName })}
            </p>
          ) : null}
        </div>
        {profile.identityConfirmedAt ? (
          <Badge tone="success">
            {t("delivery.details.confirmedOn", { date: formatDate(profile.identityConfirmedAt) })}
          </Badge>
        ) : null}
      </div>

      <section className="overflow-hidden rounded-xl border border-border bg-surface">
        <div className="flex items-center gap-2 border-b border-border px-4 py-3.5">
          <IdCard className="size-4 text-muted-foreground" aria-hidden="true" />
          <h2 className="text-[0.8125rem] font-semibold">{t("delivery.details.identityTitle")}</h2>
        </div>
        <dl className="grid gap-x-6 gap-y-3 px-4 py-4 text-xs sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">{t("auth.legalName")}</dt>
            <dd className="mt-0.5 font-medium">{profile.legalName}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t("auth.nationalIdNumber")}</dt>
            <dd className="mt-0.5 font-medium">
              {profile.nationalIdNumber || t("delivery.seller.noDocuments")}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t("auth.dateOfBirth")}</dt>
            <dd className="mt-0.5 font-medium">
              {profile.dateOfBirth ? formatDate(profile.dateOfBirth) : "—"}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t("delivery.common.phone")}</dt>
            <dd className="mt-0.5 font-medium">{profile.phone}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t("auth.residentialAddress")}</dt>
            <dd className="mt-0.5 font-medium">{profile.residentialAddress || "—"}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">
              {t("delivery.common.region")} · {t("delivery.common.district")}
            </dt>
            <dd className="mt-0.5 font-medium">
              {profile.region}
              {profile.district ? `, ${profile.district}` : ""}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t("auth.emergencyContactName")}</dt>
            <dd className="mt-0.5 font-medium">{profile.emergencyContactName || "—"}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t("auth.emergencyContactPhone")}</dt>
            <dd className="mt-0.5 font-medium">{profile.emergencyContactPhone || "—"}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-muted-foreground">{t("auth.courierExperienceNote")}</dt>
            <dd className="mt-0.5 font-medium">{profile.experienceNote || "—"}</dd>
          </div>
        </dl>
        <div className="border-t border-border px-4 py-4">
          <h3 className="text-xs font-semibold">{t("delivery.seller.documentsTitle")}</h3>
          {documents.length === 0 ? (
            <p className="mt-2 text-xs text-muted-foreground">{t("delivery.seller.noDocuments")}</p>
          ) : (
            <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
              {documents.map((document) => (
                <li
                  key={document.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-2.5 py-1.5"
                >
                  <div className="min-w-0">
                    <a
                      href={`/api/delivery/documents/${document.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-medium underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                      {t(`delivery.documentTypes.${document.type}`)}
                    </a>
                    <p className="text-[0.6875rem] text-muted-foreground">
                      {t("delivery.seller.viewDocument")}
                    </p>
                  </div>
                  <Badge tone={documentStatusTone(document.status)}>
                    {t(DOCUMENT_STATUS_LABEL_KEYS[document.status])}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-2">
        <section className="overflow-hidden rounded-xl border border-border bg-surface">
          <div className="flex items-center gap-2 border-b border-border px-4 py-3.5">
            <h2 className="text-[0.8125rem] font-semibold">
              {t("delivery.details.correctionsTitle")}
            </h2>
          </div>
          <div className="px-4 py-4">
            <p className="mb-3 text-xs leading-5 text-muted-foreground">
              {t("delivery.details.correctionsHint")}
            </p>
            <ActionForm
              action={updateDriverDetailsAction}
              submitLabel={t("delivery.common.save")}
              pendingLabel={t("delivery.common.saving")}
              variant="secondary"
            >
              <Field label={t("delivery.common.phone")} htmlFor="details-phone">
                <Input
                  id="details-phone"
                  name="phone"
                  defaultValue={profile.phone}
                  required
                  maxLength={24}
                />
              </Field>
              <Field label={t("auth.residentialAddress")} htmlFor="details-address">
                <Textarea
                  id="details-address"
                  name="residentialAddress"
                  defaultValue={profile.residentialAddress ?? ""}
                  maxLength={500}
                  rows={2}
                />
              </Field>
              <Field label={t("auth.emergencyContactName")} htmlFor="details-emergency-name">
                <Input
                  id="details-emergency-name"
                  name="emergencyContactName"
                  defaultValue={profile.emergencyContactName ?? ""}
                  maxLength={160}
                />
              </Field>
              <Field label={t("auth.emergencyContactPhone")} htmlFor="details-emergency-phone">
                <Input
                  id="details-emergency-phone"
                  name="emergencyContactPhone"
                  defaultValue={profile.emergencyContactPhone ?? ""}
                  maxLength={24}
                />
              </Field>
              <Field label={t("auth.courierExperienceNote")} htmlFor="details-experience">
                <Textarea
                  id="details-experience"
                  name="experienceNote"
                  defaultValue={profile.experienceNote ?? ""}
                  maxLength={1000}
                  rows={3}
                />
              </Field>
            </ActionForm>
          </div>
        </section>

        <section className="overflow-hidden rounded-xl border border-border bg-surface">
          <div className="flex items-center gap-2 border-b border-border px-4 py-3.5">
            <ShieldCheck className="size-4 text-muted-foreground" aria-hidden="true" />
            <h2 className="text-[0.8125rem] font-semibold">{t("delivery.details.confirmTitle")}</h2>
          </div>
          <div className="px-4 py-4">
            {profile.identityConfirmedAt ? (
              <p className="text-xs leading-5 text-muted-foreground">
                {t("delivery.details.confirmedOn", {
                  date: formatDate(profile.identityConfirmedAt),
                })}
              </p>
            ) : (
              <>
                <p className="mb-3 text-xs leading-5 text-muted-foreground">
                  {t("delivery.details.confirmHint")}
                </p>
                <ActionForm
                  action={confirmDriverDetailsAction}
                  submitLabel={t("delivery.details.confirmSubmit")}
                  pendingLabel={t("delivery.details.confirmPending")}
                />
              </>
            )}
          </div>
        </section>
      </div>
    </>
  );
}

async function DetailsSkeleton() {
  const { t } = await getServerI18n();
  return (
    <div role="status" aria-label={t("common.loading")}>
      <Skeleton className="h-7 w-52" />
      <Skeleton className="mt-2 h-3.5 w-72 max-w-full" />
      <Skeleton className="mt-5 h-72 w-full rounded-xl" />
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-80 w-full rounded-xl" />
        <Skeleton className="h-56 w-full rounded-xl" />
      </div>
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
