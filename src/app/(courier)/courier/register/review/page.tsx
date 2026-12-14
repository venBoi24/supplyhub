import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { CourierOnboardingStepper } from "@/components/delivery/courier-onboarding-stepper";
import { CourierPanel } from "@/components/delivery/courier-ui";
import { CourierStepHead, CourierStepSkeleton } from "@/components/delivery/courier-step-head";
import { CourierReviewStepForm } from "@/components/delivery/courier-review-step-form";
import {
  COURIER_ONBOARDING_STEPS,
  isCourierStepComplete,
  requiredDocumentSlotStates,
} from "@/features/delivery/courier-onboarding";
import { courierLifecycleLabelKey, courierLifecycleTone } from "@/features/delivery/courier-status";
import { courierAcceptanceView } from "@/features/legal/acceptance-view";
import { getServerI18n } from "@/i18n/server";
import type { Translator } from "@/i18n/dictionary";
import { requireCourierReviewAccess } from "@/server/auth/guards";
import {
  courierRowLifecycle,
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
  const [{ t, formatDate }, access, params] = await Promise.all([
    getServerI18n(),
    requireCourierReviewAccess(),
    searchParams,
  ]);

  const row = access.row;
  const state = courierStateOf(row);
  const lifecycle = courierRowLifecycle(row);
  const flag = (key: string) => {
    const raw = params[key];
    return (Array.isArray(raw) ? raw[0] : raw) === "1";
  };

  const submitted = row.applicationStatus !== "DRAFT";
  const returned = lifecycle === "rejected" || lifecycle === "resubmission";
  const pendingReview = lifecycle === "submitted";
  const headTitle = returned
    ? t("delivery.courier.dossier.rejectedHeading")
    : pendingReview
      ? t("delivery.courierOnboarding.submittedTitle")
      : submitted
        ? t(courierLifecycleLabelKey(lifecycle, row.registrationSource))
        : t("delivery.courierOnboarding.reviewTitle");
  const headDescription = returned
    ? (row.rejectionReason ?? row.reviewNote ?? undefined)
    : pendingReview
      ? t("delivery.courierOnboarding.submittedBody")
      : submitted
        ? undefined
        : t("delivery.courierOnboarding.reviewIntro");
  // The final action is only offered once the server agrees every step is finished; the same
  // check runs again inside the submit action, so a crafted post cannot skip a step either.
  // A refused required capture still occupies its slot, so it keeps the verification step open too.
  const slots = requiredDocumentSlotStates({
    documents: Array.isArray(row.documents) ? row.documents : [],
    vehicleType: row.vehicle?.type ?? null,
    ownerType: row.vehicle?.ownerType ?? null,
    registrationSource: row.registrationSource,
    selfieSkipped: Boolean(row.verificationSkippedAt),
  });
  const blockedDocuments = slots.some((slot) => !slot.satisfied);
  const missingStep = submitted
    ? null
    : (COURIER_ONBOARDING_STEPS.find((step) => !isCourierStepComplete(step.id, state)) ??
      (blockedDocuments
        ? (COURIER_ONBOARDING_STEPS.find((step) => step.id === "verification") ?? null)
        : null));
  // A courier employed by a seller is bound by the seller-managed document and an unattached one by the
  // independent-agent document. Which of the two applies is read from their own profile, never asked of
  // the browser, and the delivery company that may employ them is never accepted on anyone's behalf.
  const acceptance = submitted ? null : await courierAcceptanceView(access.actor.id);

  return (
    <>
      <CourierOnboardingStepper state={state} active="review" />

      <CourierStepHead
        title={headTitle}
        description={headDescription}
        note={submitted ? undefined : t("delivery.courierOnboarding.reviewNote")}
      />

      {!submitted && flag("saved") ? (
        <Notice tone="success" className="mb-4">
          {t("delivery.courierOnboarding.serviceSaved")}
        </Notice>
      ) : null}

      {submitted ? (
        <CourierPanel className="max-w-3xl p-5 sm:p-8">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={courierLifecycleTone(lifecycle)}>
              {t(courierLifecycleLabelKey(lifecycle, row.registrationSource))}
            </Badge>
            {row.submittedAt ? (
              <span className="text-xs text-muted-foreground tabular-nums">
                {t("delivery.courier.dossier.submittedOnLabel")}: {formatDate(row.submittedAt)}
              </span>
            ) : null}
          </div>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">
            {pendingReview
              ? t("delivery.courier.dossier.waitingBody")
              : returned
                ? t("delivery.courier.dossier.rejectedBody")
                : null}
          </p>

          <div className="mt-6">
            <Button asChild>
              <Link href="/courier">{t("delivery.courierApp.application.statusLink")}</Link>
            </Button>
          </div>
        </CourierPanel>
      ) : (
        <CourierPanel className="max-w-3xl p-5 sm:p-8">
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
        </CourierPanel>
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
