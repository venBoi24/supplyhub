import type { Metadata } from "next";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { ActionForm } from "@/components/delivery/action-form";
import { CourierPageHeader, CourierPanel } from "@/components/delivery/courier-ui";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { updateCourierProfileAction } from "@/features/delivery/actions";
import { getCourierProfileByUser } from "@/server/delivery/queries";
import { requireCourier } from "@/server/auth/guards";
import { getServerI18n } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.courier.profileTitle"),
    description: t("delivery.courier.profileIntro"),
    robots: { index: false, follow: false },
  };
}

export default function CourierProfilePage() {
  return (
    <Suspense fallback={<ProfileSkeleton />}>
      <ProfileContent />
    </Suspense>
  );
}

async function ProfileContent() {
  const [{ t }, { actor }] = await Promise.all([
    getServerI18n(),
    requireCourier("/courier/profile"),
  ]);
  const profile = await getCourierProfileByUser(actor.id);
  if (!profile) return null;

  return (
    <div className="mx-auto max-w-3xl">
      <CourierPageHeader
        eyebrow={t("delivery.courierApp.settings.verificationTitle")}
        title={t("delivery.courier.profileTitle")}
        description={t("delivery.courier.profileIntro")}
        action={
          <Button asChild variant="ghost" size="sm">
            <Link href="/courier/settings/account">
              <ArrowLeft className="size-4" aria-hidden="true" />
              {t("delivery.courierApp.settings.title")}
            </Link>
          </Button>
        }
      />

      <CourierPanel className="p-5 sm:p-6">
        <ActionForm
          action={updateCourierProfileAction}
          submitLabel={t("delivery.common.save")}
          pendingLabel={t("delivery.common.saving")}
        >
          <Field label={t("delivery.common.name")} htmlFor="profile-legal-name">
            <Input
              id="profile-legal-name"
              name="legalName"
              defaultValue={profile.legalName}
              required
              minLength={3}
              maxLength={160}
            />
          </Field>
          <Field label={t("delivery.common.phone")} htmlFor="profile-phone">
            <Input
              id="profile-phone"
              name="phone"
              defaultValue={profile.phone}
              required
              minLength={7}
              maxLength={20}
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("delivery.common.region")} htmlFor="profile-region">
              <Input
                id="profile-region"
                name="region"
                defaultValue={profile.region}
                required
                minLength={2}
                maxLength={80}
              />
            </Field>
            <Field label={t("delivery.common.district")} htmlFor="profile-district">
              <Input
                id="profile-district"
                name="district"
                defaultValue={profile.district}
                required
                minLength={2}
                maxLength={80}
              />
            </Field>
          </div>
          <Field label={t("delivery.common.address")} htmlFor="profile-address">
            <Textarea
              id="profile-address"
              name="residentialAddress"
              defaultValue={profile.residentialAddress ?? ""}
              maxLength={400}
            />
          </Field>
          <Field label={t("delivery.common.experience")} htmlFor="profile-experience">
            <Textarea
              id="profile-experience"
              name="experienceNote"
              defaultValue={profile.experienceNote ?? ""}
              maxLength={1000}
            />
          </Field>
        </ActionForm>
      </CourierPanel>
    </div>
  );
}

async function ProfileSkeleton() {
  const { t } = await getServerI18n();
  return (
    <div role="status" aria-label={t("common.loading")}>
      <Skeleton className="h-8 w-44" />
      <Skeleton className="mt-2 h-4 w-72 max-w-full" />
      <Skeleton className="mt-6 h-96 w-full rounded-2xl" />
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
