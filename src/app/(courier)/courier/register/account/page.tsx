import type { Metadata } from "next";
import { Suspense } from "react";

import { Notice } from "@/components/ui/notice";
import {
  CourierAccountStepForm,
  CourierProfileStartForm,
} from "@/components/delivery/courier-account-step-form";
import { CourierOnboardingStepper } from "@/components/delivery/courier-onboarding-stepper";
import { CourierPanel } from "@/components/delivery/courier-ui";
import { CourierStepHead, CourierStepSkeleton } from "@/components/delivery/courier-step-head";
import { emptyCourierOnboardingState } from "@/features/delivery/courier-onboarding";
import { getServerI18n } from "@/i18n/server";
import { requireCourierAccountAccess } from "@/server/auth/guards";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("delivery.courierOnboarding.accountTitle"),
    description: t("delivery.courierOnboarding.accountIntro"),
    robots: { index: false, follow: false },
  };
}

export default function CourierRegisterAccountPage() {
  return (
    <Suspense fallback={<CourierStepSkeleton />}>
      <AccountContent />
    </Suspense>
  );
}

async function AccountContent() {
  const [{ t }, access] = await Promise.all([getServerI18n(), requireCourierAccountAccess()]);

  return (
    <>
      <CourierOnboardingStepper state={emptyCourierOnboardingState()} active="account" />

      <CourierStepHead
        title={t("delivery.courierOnboarding.accountTitle")}
        description={t("delivery.courierOnboarding.accountIntro")}
        note={t("auth.courierAccountNote")}
      />

      <CourierPanel className="max-w-3xl p-5 sm:p-8">
        {access.actor ? (
          <CourierProfileStartForm defaults={{ name: access.actor.name, phone: "" }} />
        ) : (
          <CourierAccountStepForm />
        )}
      </CourierPanel>

      {access.actor ? null : (
        <Notice tone="info" className="mt-4 text-xs leading-5">
          <a
            href="/sign-in?next=%2Fcourier%2Fregister"
            className="rounded font-medium underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            {t("delivery.courierOnboarding.hasAccount")}
          </a>
        </Notice>
      )}
    </>
  );
}

export const instant = false;
