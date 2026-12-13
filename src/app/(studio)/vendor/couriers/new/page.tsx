import type { Metadata } from "next";
import { ArrowLeft, IdCard, UserPlus } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { ActionForm } from "@/components/delivery/action-form";
import { StudioPageHead } from "@/components/vendor/studio-page-head";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { createManagedDriverAction } from "@/features/delivery/actions";
import { requireApprovedVendor } from "@/server/auth/guards";
import { getServerI18n } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.seller.addDriverTitle"),
    description: t("delivery.seller.addDriverIntro"),
    robots: { index: false, follow: false },
  };
}

export default function NewManagedDriverPage() {
  return (
    <Suspense fallback={<AddDriverSkeleton />}>
      <AddDriverContent />
    </Suspense>
  );
}

async function AddDriverContent() {
  const { t } = await getServerI18n();
  await requireApprovedVendor("/vendor/couriers/new");

  return (
    <>
      <Link
        href="/vendor/couriers"
        className="mb-4 inline-flex items-center gap-1.5 rounded-sm text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none"
      >
        <ArrowLeft className="size-3.5" aria-hidden="true" />
        {t("delivery.seller.couriersTitle")}
      </Link>

      <StudioPageHead
        title={t("delivery.seller.addDriverTitle")}
        description={t("delivery.seller.addDriverIntro")}
        note={t("delivery.seller.addDriverPasswordNote")}
      />

      <section className="overflow-hidden rounded-xl border border-border bg-surface">
        <div className="flex items-center gap-2 border-b border-border px-4 py-3.5">
          <UserPlus className="size-4 text-muted-foreground" aria-hidden="true" />
          <h2 className="text-[0.8125rem] font-semibold">
            {t("delivery.seller.addDriverDetailsTitle")}
          </h2>
        </div>
        <div className="px-4 py-4">
          <ActionForm
            action={createManagedDriverAction}
            submitLabel={t("delivery.seller.addDriverSubmit")}
            pendingLabel={t("delivery.seller.addDriverPending")}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t("delivery.common.name")} htmlFor="driver-name">
                <Input id="driver-name" name="name" required maxLength={160} />
              </Field>
              <Field label={t("auth.legalName")} htmlFor="driver-legal-name">
                <Input id="driver-legal-name" name="legalName" required maxLength={160} />
              </Field>
              <Field label={t("delivery.common.email")} htmlFor="driver-email">
                <Input id="driver-email" name="email" type="email" required maxLength={255} />
              </Field>
              <Field
                label={t("delivery.common.phone")}
                htmlFor="driver-phone"
                hint={t("auth.phoneHint")}
              >
                <Input id="driver-phone" name="phone" required maxLength={24} />
              </Field>
              <Field label={t("auth.nationalIdNumber")} htmlFor="driver-national-id">
                <Input id="driver-national-id" name="nationalIdNumber" required maxLength={40} />
              </Field>
              <Field label={t("auth.dateOfBirth")} htmlFor="driver-dob">
                <Input id="driver-dob" name="dateOfBirth" type="date" />
              </Field>
              <Field label={t("delivery.common.region")} htmlFor="driver-region">
                <Input id="driver-region" name="region" required maxLength={80} />
              </Field>
              <Field label={t("delivery.common.district")} htmlFor="driver-district">
                <Input id="driver-district" name="district" required maxLength={80} />
              </Field>
              <div className="sm:col-span-2">
                <Field
                  label={t("auth.residentialAddress")}
                  htmlFor="driver-address"
                  hint={t("delivery.seller.addDriverAddressHint")}
                >
                  <Input id="driver-address" name="residentialAddress" maxLength={500} />
                </Field>
              </div>
            </div>

            <div className="mt-2 rounded-lg border border-border p-3">
              <div className="flex items-center gap-2">
                <IdCard className="size-4 text-muted-foreground" aria-hidden="true" />
                <h3 className="text-xs font-semibold">{t("delivery.seller.addDriverDocsTitle")}</h3>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <Field
                  label={t("delivery.documentTypes.SELFIE")}
                  htmlFor="driver-selfie"
                  hint={t("delivery.seller.addDriverSelfieHint")}
                >
                  <Input
                    id="driver-selfie"
                    name="selfie"
                    type="file"
                    required
                    accept="image/jpeg,image/png,image/webp"
                  />
                </Field>
                <Field
                  label={t("delivery.documentTypes.NATIONAL_ID")}
                  htmlFor="driver-national-id-file"
                  hint={t("delivery.seller.addDriverNationalIdHint")}
                >
                  <Input
                    id="driver-national-id-file"
                    name="nationalId"
                    type="file"
                    required
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                  />
                </Field>
              </div>
            </div>
          </ActionForm>
        </div>
      </section>
    </>
  );
}

async function AddDriverSkeleton() {
  const { t } = await getServerI18n();
  return (
    <div role="status" aria-label={t("common.loading")}>
      <Skeleton className="h-7 w-52" />
      <Skeleton className="mt-2 h-3.5 w-72 max-w-full" />
      <Skeleton className="mt-5 h-96 w-full rounded-xl" />
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
