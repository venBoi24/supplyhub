import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Notice } from "@/components/ui/notice";
import { CourierOnboardingStepper } from "@/components/delivery/courier-onboarding-stepper";
import { CourierStepHead, CourierStepSkeleton } from "@/components/delivery/courier-step-head";
import { CourierReviewStepForm } from "@/components/delivery/courier-review-step-form";
import {
  COURIER_ONBOARDING_STEPS,
  isCourierStepComplete,
} from "@/features/delivery/courier-onboarding";
import { courierAcceptanceView } from "@/features/legal/acceptance-view";
import { getServerI18n } from "@/i18n/server";
import type { Translator } from "@/i18n/dictionary";
import { requireCourierReviewAccess } from "@/server/auth/guards";
import {
  courierStateOf,
  type CourierOnboardingRow,
} from "@/server/delivery/courier-onboarding-row";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("delivery.courierOnboarding.reviewTitle"),
    description: t("delivery.courierOnboarding.reviewIntro"),
    robots: { index: false, follow: false },
  };
}

export default function CourierRegisterReviewPage({
  searchParams,
}: PageProps<"/courier/register/review">) {
  return (
    <Suspense fallback={<CourierStepSkeleton />}>
      <ReviewContent searchParams={searchParams} />
    </Suspense>
  );
}

async function ReviewContent({
  searchParams,
}: {
  searchParams: PageProps<"/courier/register/review">["searchParams"];
}) {
  const [{ t }, access, params] = await Promise.all([
    getServerI18n(),
    requireCourierReviewAccess(),
    searchParams,
  ]);

  const row = access.row;
  const state = courierStateOf(row);
  const flag = (key: string) => {
    const raw = params[key];
    return (Array.isArray(raw) ? raw[0] : raw) === "1";
  };

  const submitted = row.applicationStatus !== "DRAFT";
  // The final action is only offered once the server agrees every step is finished; the same
  // check runs again inside the submit action, so a crafted post cannot skip a step either.
  const missingStep = submitted
    ? null
    : (COURIER_ONBOARDING_STEPS.find((step) => !isCourierStepComplete(step.id, state)) ?? null);
  // A courier employed by a seller is bound by the seller-managed document and an unattached one by the
  // independent-agent document. Which of the two applies is read from their own profile, never asked of
  // the browser, and the delivery company that may employ them is never accepted on anyone's behalf.
  const acceptance = submitted ? null : await courierAcceptanceView(access.actor.id);

  return (
    <>
      <CourierOnboardingStepper state={state} active="review" />

      <CourierStepHead
        title={
          submitted
            ? t("delivery.courierOnboarding.submittedTitle")
            : t("delivery.courierOnboarding.reviewTitle")
        }
        description={
          submitted
            ? t("delivery.courierOnboarding.submittedBody")
            : t("delivery.courierOnboarding.reviewIntro")
        }
        note={submitted ? undefined : t("delivery.courierOnboarding.reviewNote")}
      />

      {flag("submitted") || submitted ? (
        <Notice tone="success" className="mb-4">
          {t("delivery.courierOnboarding.submittedBody")}
        </Notice>
      ) : flag("saved") ? (
        <Notice tone="success" className="mb-4">
          {t("delivery.courierOnboarding.serviceSaved")}
        </Notice>
      ) : null}

      {submitted ? (
        <div className="max-w-3xl rounded-xl border border-border bg-surface p-5 sm:p-8">
          <dl className="space-y-3 text-sm">
            <div>
              <dt className="text-xs text-muted-foreground">
                {t("delivery.courier.applicationStatusLabel")}
              </dt>
              <dd className="font-medium">
                {t(`delivery.statuses.application.${row.applicationStatus}`)}
              </dd>
            </div>
          </dl>

          <div className="mt-6">
            <Link
              href="/courier"
              className="hover:bg-accent-strong inline-flex rounded-md bg-accent px-4 py-2 text-sm font-medium text-primary-foreground transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {t("delivery.courierOnboarding.goToDashboard")}
            </Link>
          </div>
        </div>
      ) : (
        <div className="max-w-3xl rounded-xl border border-border bg-surface p-5 sm:p-8">
          <CourierReviewStepForm
            sections={COURIER_ONBOARDING_STEPS.map((step) => ({
              href: step.href,
              label: t(step.labelKey),
              complete: isCourierStepComplete(step.id, state),
              lines: summaryLines(step.id, row, t),
            }))}
            documents={row.documentTypes.map((type) => t(`delivery.documentTypes.${type}`))}
            acceptance={acceptance?.controls ?? []}
            missingStep={
              missingStep ? { href: missingStep.href, label: t(missingStep.labelKey) } : null
            }
          />
        </div>
      )}
    </>
  );
}

/**
 * The answers as they are stored, not as they were last typed. Reading the row is what lets this page
 * be honest about a step that was completed on another device or before a sign-out.
 */
function summaryLines(
  step: (typeof COURIER_ONBOARDING_STEPS)[number]["id"],
  row: CourierOnboardingRow,
  t: Translator,
): string[] {
  switch (step) {
    case "account":
      return [
        row.legalName,
        row.phone,
        `${row.region}${row.district ? ` · ${row.district}` : ""}`,
      ].filter(Boolean);
    case "personal":
      return [
        row.residentialAddress ?? "",
        row.dateOfBirth ? row.dateOfBirth.toISOString().slice(0, 10) : "",
        [row.emergencyContactName, row.emergencyContactPhone].filter(Boolean).join(" · "),
      ].filter(Boolean);
    case "verification":
      return [
        row.nationalIdNumber ? `${t("auth.nationalIdNumber")}: ${row.nationalIdNumber}` : "",
        row.licenceNumber
          ? `${t("auth.drivingLicenceNumber")}: ${row.licenceNumber}${
              row.licenceClass ? ` (${row.licenceClass})` : ""
            }`
          : "",
        row.vehicle
          ? [
              t(`delivery.statuses.vehicle.${row.vehicle.type}`),
              [row.vehicle.make, row.vehicle.model].filter(Boolean).join(" "),
              row.vehicle.plateNumber
                ? `${t("auth.vehiclePlateNumber")}: ${row.vehicle.plateNumber}`
                : "",
              row.vehicle.ownerType
                ? [t(`delivery.ownerTypes.${row.vehicle.ownerType}`), row.vehicle.ownerName ?? ""]
                    .filter(Boolean)
                    .join(" ")
                : "",
            ]
              .filter(Boolean)
              .join(" · ")
          : "",
        ...row.documentTypes.map((type) => t(`delivery.documentTypes.${type}`)),
      ].filter(Boolean);
    case "service":
      return [
        row.serviceAreas
          .map((area) => (area.district ? `${area.region}, ${area.district}` : area.region))
          .join(" · "),
        row.availabilityPreference ? t(`auth.availability${cap(row.availabilityPreference)}`) : "",
        row.experienceNote ?? "",
      ].filter(Boolean);
  }
}

function cap(value: string): string {
  return value.charAt(0) + value.slice(1).toLowerCase();
}

export const instant = false;
