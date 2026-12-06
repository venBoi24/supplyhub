import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { ActionForm } from "@/components/delivery/action-form";
import { Field, Textarea } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { registerCompanyAction } from "@/features/delivery/actions";
import { getServerI18n } from "@/i18n/server";
import { requireActor } from "@/server/auth/guards";
import { getDatabase } from "@/server/db/client";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.company.registerTitle"),
    description: t("delivery.company.registerIntro"),
    robots: { index: false, follow: false },
  };
}

export default function CompanyRegisterPage() {
  return (
    <Suspense fallback={<RegisterSkeleton />}>
      <RegisterContent />
    </Suspense>
  );
}

async function RegisterContent() {
  const [{ t }, actor] = await Promise.all([
    getServerI18n(),
    requireActor("/courier/company/register"),
  ]);

  if (actor.role === "ADMIN" || actor.role === "VENDOR" || actor.role === "COURIER") {
    redirect("/account?denied=company");
  }

  const existing = await getDatabase().deliveryCompany.findUnique({
    where: { userId: actor.id },
    select: { id: true },
  });
  if (existing) redirect("/courier/company");

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] sm:text-[1.75rem]">
        {t("delivery.company.registerTitle")}
      </h1>
      <p className="mt-1 text-xs leading-5 text-muted-foreground sm:text-[0.8125rem]">
        {t("delivery.company.registerIntro")}
      </p>

      <div className="mt-5 rounded-xl border border-border bg-surface p-5 sm:p-6">
        <ActionForm
          action={registerCompanyAction}
          submitLabel={t("delivery.company.registerSubmit")}
          pendingLabel={t("delivery.common.saving")}
        >
          <Field label={t("delivery.common.companyName")} htmlFor="company-name">
            <Input id="company-name" name="name" required minLength={2} maxLength={160} />
          </Field>
          <Field label={t("delivery.common.registrationNumber")} htmlFor="company-reg">
            <Input
              id="company-reg"
              name="registrationNumber"
              required
              minLength={2}
              maxLength={80}
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("delivery.common.phone")} htmlFor="company-phone">
              <Input id="company-phone" name="phone" required minLength={7} maxLength={20} />
            </Field>
            <Field label={t("delivery.common.email")} htmlFor="company-email">
              <Input id="company-email" name="email" type="email" required maxLength={160} />
            </Field>
          </div>
          <Field label={t("delivery.common.address")} htmlFor="company-address">
            <Input
              id="company-address"
              name="addressLine1"
              required
              minLength={3}
              maxLength={200}
            />
          </Field>
          <Field label={t("delivery.common.addressLine2")} htmlFor="company-address-2">
            <Input id="company-address-2" name="addressLine2" maxLength={200} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={t("delivery.common.city")} htmlFor="company-city">
              <Input id="company-city" name="city" required minLength={2} maxLength={80} />
            </Field>
            <Field label={t("delivery.common.region")} htmlFor="company-region">
              <Input id="company-region" name="region" required minLength={2} maxLength={80} />
            </Field>
            <Field label={t("delivery.common.district")} htmlFor="company-district">
              <Input id="company-district" name="district" maxLength={80} />
            </Field>
          </div>
          <Field
            label={t("delivery.common.countryCode")}
            htmlFor="company-country"
            hint={t("delivery.common.countryCodeHint")}
          >
            <Input
              id="company-country"
              name="countryCode"
              required
              minLength={2}
              maxLength={2}
              defaultValue="TZ"
            />
          </Field>
          <Field label={t("delivery.common.description")} htmlFor="company-description">
            <Textarea id="company-description" name="description" maxLength={2000} />
          </Field>
        </ActionForm>
      </div>
    </div>
  );
}

async function RegisterSkeleton() {
  const { t } = await getServerI18n();
  return (
    <div role="status" aria-label={t("common.loading")}>
      <Skeleton className="h-7 w-56" />
      <Skeleton className="mt-2 h-3.5 w-72 max-w-full" />
      <Skeleton className="mt-5 h-96 w-full rounded-xl" />
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
