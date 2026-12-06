import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { ActionForm } from "@/components/delivery/action-form";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { registerCourierAction } from "@/features/delivery/actions";
import { getServerI18n } from "@/i18n/server";
import { getSessionActor } from "@/server/auth/session";
import { getDatabase } from "@/server/db/client";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.courier.registerTitle"),
    description: t("delivery.courier.registerIntro"),
    robots: { index: false, follow: false },
  };
}

export default function CourierRegisterPage() {
  return (
    <Suspense fallback={<RegisterSkeleton />}>
      <RegisterContent />
    </Suspense>
  );
}

async function RegisterContent() {
  const { t } = await getServerI18n();
  const actor = await getSessionActor();

  // Visitors are anonymous, so send them to account creation with the courier role
  // already chosen instead of a sign-in page they cannot use.
  if (!actor) redirect("/sign-up?accountType=COURIER");

  if (actor.role === "ADMIN" || actor.role === "VENDOR" || actor.role === "DELIVERY_COMPANY") {
    redirect("/account?denied=courier");
  }

  const existing = await getDatabase().courierProfile.findUnique({
    where: { userId: actor.id },
    select: { id: true },
  });
  if (existing) redirect("/courier");

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] sm:text-[1.75rem]">
        {t("delivery.courier.registerTitle")}
      </h1>
      <p className="mt-1 text-xs leading-5 text-muted-foreground sm:text-[0.8125rem]">
        {t("delivery.courier.registerIntro")}
      </p>

      <div className="mt-5 rounded-xl border border-border bg-surface p-5 sm:p-6">
        <ActionForm
          action={registerCourierAction}
          submitLabel={t("delivery.courier.registerSubmit")}
          pendingLabel={t("delivery.common.saving")}
        >
          <Field label={t("delivery.common.name")} htmlFor="register-legal-name">
            <Input
              id="register-legal-name"
              name="legalName"
              required
              minLength={3}
              maxLength={160}
            />
          </Field>
          <Field label={t("delivery.common.phone")} htmlFor="register-phone">
            <Input id="register-phone" name="phone" required minLength={7} maxLength={20} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("delivery.common.region")} htmlFor="register-region">
              <Input id="register-region" name="region" required minLength={2} maxLength={80} />
            </Field>
            <Field label={t("delivery.common.district")} htmlFor="register-district">
              <Input id="register-district" name="district" required minLength={2} maxLength={80} />
            </Field>
          </div>
          <p className="text-xs leading-5 text-muted-foreground">
            {t("delivery.courier.registerHint")}
          </p>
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
      <Skeleton className="mt-5 h-80 w-full rounded-xl" />
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
