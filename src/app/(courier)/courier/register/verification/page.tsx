import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { CourierOnboardingStepper } from "@/components/delivery/courier-onboarding-stepper";
import { ActionForm } from "@/components/delivery/action-form";
import { CourierLicenceDetailsForm } from "@/components/delivery/courier-licence-details-form";
import { CourierSlotCard } from "@/components/delivery/courier-verification-slot";
import { CourierPanel } from "@/components/delivery/courier-ui";
import { CourierStepHead, CourierStepSkeleton } from "@/components/delivery/courier-step-head";
import { CourierVehicleDetailsForm } from "@/components/delivery/courier-vehicle-details-form";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import {
  courierVerificationSlotByType,
  isAuthorizationRequired,
  isLicenceRequired,
  requiredVerificationSlots,
} from "@/features/delivery/verification-rules";
import { isCourierStepComplete } from "@/features/delivery/courier-onboarding";
import { skipCourierVerificationAction } from "@/features/delivery/courier-onboarding-actions";
import { getServerI18n } from "@/i18n/server";
import type { Translator } from "@/i18n/dictionary";
import { requireCourierOnboardingAccess } from "@/server/auth/guards";
import type { CourierOnboardingRow } from "@/server/delivery/courier-onboarding-row";
import { courierStateOf } from "@/server/delivery/courier-onboarding-row";

import type { DeliveryDocumentType, VehicleOwnerType, VehicleType } from "@/generated/prisma/enums";

import type { CourierSlotCardProps } from "@/components/delivery/courier-verification-slot";

/**
 * The consolidated verification step: identity documents, licence details, vehicle details and
 * ownership, one page. An independent courier sees four labelled sections; a seller-managed
 * driver sees only the identity section, because the licence and vehicle demands belong to the
 * independent route and must never gate theirs.
 *
 * Every card shows only what the server actually holds — the row list comes from the application's
 * live documents, newest per slot — and the card itself decides which device affordance to render:
 * a phone offers its camera, a desktop offers a QR handoff. Nothing here guesses the surface from
 * viewport width; `CourierSlotCard` reads capabilities.
 */
export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("delivery.courierOnboarding.verificationTitle"),
    description: t("delivery.courierOnboarding.verificationIntro"),
    robots: { index: false, follow: false },
  };
}

export default function CourierRegisterVerificationPage({
  searchParams,
}: PageProps<"/courier/register/verification">) {
  return (
    <Suspense fallback={<CourierStepSkeleton />}>
      <VerificationContent searchParams={searchParams} />
    </Suspense>
  );
}

async function VerificationContent({
  searchParams,
}: {
  searchParams: PageProps<"/courier/register/verification">["searchParams"];
}) {
  const [{ t }, access, params] = await Promise.all([
    getServerI18n(),
    requireCourierOnboardingAccess("verification"),
    searchParams,
  ]);

  const row = access.row;
  if (!row) return null;

  const saved = Array.isArray(params.saved) ? params.saved[0] : params.saved;
  const state = courierStateOf(row);
  const vehicleType = row.vehicle ? (row.vehicle.type as VehicleType) : null;
  const ownerType = row.vehicle?.ownerType ? (row.vehicle.ownerType as VehicleOwnerType) : null;
  // Registration source decides what may be demanded here: a seller-managed driver owes
  // their seller the NIDA and a live selfie only — no licence answers, no vehicle section.
  const sellerManaged = row.registrationSource === "SELLER_MANAGED";
  const licenceRequired = isLicenceRequired(vehicleType);
  const authorizationRequired = isAuthorizationRequired(ownerType);
  const required = requiredVerificationSlots({
    vehicleType,
    ownerType,
    registrationSource: row.registrationSource,
  });
  const frozen = row.applicationStatus !== "DRAFT";
  const complete = isCourierStepComplete("verification", state);
  const hasSelfie = row.documentTypes.includes("SELFIE");

  const cardDocument = (type: DeliveryDocumentType): CourierSlotCardProps["document"] =>
    documentForType(row.documents, type);

  const missingDocuments = required.filter((type) => !cardDocument(type)).length;

  const renderSlot = (type: DeliveryDocumentType) => (
    <SlotCard
      t={t}
      type={type}
      requiredTypes={required}
      frozen={frozen}
      documents={row.documents}
    />
  );

  return (
    <>
      <CourierOnboardingStepper state={state} active="verification" />

      <CourierStepHead
        title={t("delivery.courierOnboarding.verificationTitle")}
        description={t("delivery.courierOnboarding.verificationIntro")}
      />

      {saved === "1" ? (
        <Notice tone="success" className="mb-4">
          {t("delivery.courierOnboarding.stepSaved")}
        </Notice>
      ) : null}

      {row.verificationSkippedAt && !hasSelfie ? (
        <Notice tone="warning" className="mb-4">
          {t("delivery.verification.skippedNotice")}
        </Notice>
      ) : null}

      <div className="max-w-3xl space-y-4">
        <CourierPanel as="div" className="p-4 sm:p-5">
          <div>
            <SectionHeading
              id="verification-identity"
              title={t("delivery.verification.sections.identity")}
              description={t("delivery.verification.sections.identityHint")}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              {renderSlot("NATIONAL_ID_FRONT")}
              {renderSlot("NATIONAL_ID_BACK")}
              {renderSlot("SELFIE")}
            </div>
            {!sellerManaged && !frozen && !hasSelfie && !row.verificationSkippedAt ? (
              <div className="mt-3 rounded-xl border border-border/70 bg-surface-sunken/40 p-4">
                <p className="text-sm font-medium text-foreground">
                  {t("delivery.verification.skipSelfie")}
                </p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  {t("delivery.verification.skipSelfieHint")}
                </p>
                <ActionForm
                  action={skipCourierVerificationAction}
                  submitLabel={t("delivery.verification.skipSelfie")}
                  pendingLabel={t("delivery.common.saving")}
                  variant="secondary"
                  className="mt-3"
                />
              </div>
            ) : null}
          </div>
        </CourierPanel>

        {!sellerManaged ? (
          <>
            <CourierPanel as="div" className="p-4 sm:p-5">
              <div>
                <SectionHeading
                  id="verification-licence"
                  title={t("delivery.verification.sections.licence")}
                  description={
                    licenceRequired
                      ? t("delivery.verification.licenceRequiredHint")
                      : t("delivery.verification.sections.licenceHint")
                  }
                />
                <div className="space-y-3">
                  <div className="rounded-xl border border-border/70 bg-surface-sunken/40 p-4">
                    <CourierLicenceDetailsForm
                      defaults={{
                        nationalIdNumber: row.nationalIdNumber ?? "",
                        drivingLicenceNumber: row.licenceNumber ?? "",
                        licenceClass: row.licenceClass ?? "",
                      }}
                      licenceRequired={licenceRequired}
                    />
                  </div>
                  {licenceRequired ? renderSlot("DRIVING_LICENCE") : null}
                </div>
              </div>
            </CourierPanel>

            <CourierPanel as="div" className="p-4 sm:p-5">
              <div>
                <SectionHeading
                  id="verification-vehicle"
                  title={t("delivery.verification.sections.vehicle")}
                  description={t("delivery.verification.sections.vehicleHint")}
                />
                <div className="space-y-3">
                  <div className="rounded-xl border border-border/70 bg-surface-sunken/40 p-4">
                    <CourierVehicleDetailsForm
                      defaults={{
                        vehicleType: row.vehicle?.type ?? "",
                        vehicleMake: row.vehicle?.make ?? "",
                        vehicleModel: row.vehicle?.model ?? "",
                        vehiclePlateNumber: row.vehicle?.plateNumber ?? "",
                        vehicleCountryCode: row.vehicle?.countryCode ?? "TZ",
                        vehicleCapacityKg: row.vehicle?.capacityKg ?? "",
                        vehicleOwnerType: row.vehicle?.ownerType ?? "",
                        vehicleOwnerName: row.vehicle?.ownerName ?? "",
                      }}
                    />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {renderSlot("VEHICLE_PHOTO")}
                    {renderSlot("VEHICLE_REGISTRATION")}
                  </div>
                </div>
              </div>
            </CourierPanel>

            {authorizationRequired ? (
              <CourierPanel as="div" className="p-4 sm:p-5">
                <div>
                  <SectionHeading
                    id="verification-ownership"
                    title={t("delivery.verification.sections.ownership")}
                    description={t("delivery.verification.sections.ownershipHint")}
                  />
                  {renderSlot("VEHICLE_AUTHORIZATION")}
                </div>
              </CourierPanel>
            ) : null}
          </>
        ) : null}

        <div className="flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-border/60 pt-5">
          {complete ? (
            <Button asChild size="sm">
              <Link href="/courier/register/service">
                {t("delivery.courierOnboarding.continue")}
              </Link>
            </Button>
          ) : null}
          <Link
            href="/courier/register/personal"
            className="inline-flex items-center rounded text-sm text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            {t("delivery.courierOnboarding.back")}
          </Link>
          {!complete ? (
            <p className="w-full text-xs text-muted-foreground" role="status">
              {missingDocuments > 0
                ? t("delivery.verification.documentsRemaining", {
                    count: String(missingDocuments),
                  })
                : t("delivery.verification.incompleteHint")}
            </p>
          ) : null}
        </div>
      </div>
    </>
  );
}

function documentForType(
  documents: CourierOnboardingRow["documents"],
  type: DeliveryDocumentType,
): CourierSlotCardProps["document"] {
  let latest: CourierOnboardingRow["documents"][number] | null = null;
  for (const document of documents) {
    if (document.type === type) latest = document;
  }
  if (!latest) return null;

  return {
    id: latest.id,
    status: latest.status,
    previewUrl:
      latest.contentType === "application/pdf" ? null : `/api/delivery/documents/${latest.id}`,
    takenAt: latest.createdAt.toISOString(),
    byteSize: latest.byteSize,
  };
}

function SlotCard({
  t,
  type,
  requiredTypes,
  frozen,
  documents,
}: {
  t: Translator;
  type: DeliveryDocumentType;
  requiredTypes: DeliveryDocumentType[];
  frozen: boolean;
  documents: CourierOnboardingRow["documents"];
}) {
  const slot = courierVerificationSlotByType(type);
  if (!slot) return null;
  return (
    <CourierSlotCard
      slot={slot.type}
      label={t(slot.labelKey)}
      hint={t(slot.hintKey)}
      cameraOnly={slot.cameraOnly}
      acceptsPdf={slot.acceptsPdf}
      required={requiredTypes.includes(type)}
      frozen={frozen}
      allowHandoff={slot.handoff}
      document={documentForType(documents, type)}
    />
  );
}

function SectionHeading({
  id,
  title,
  description,
}: {
  id: string;
  title: string;
  description: string;
}) {
  return (
    <div className="mb-3">
      <h2 id={id} className="flex items-center gap-2.5 text-base font-semibold text-foreground">
        <span
          aria-hidden="true"
          className="h-4 w-1 shrink-0 rounded-full bg-accent"
        />
        {title}
      </h2>
      <p className="mt-1 pl-3.5 text-xs leading-5 text-muted-foreground">{description}</p>
    </div>
  );
}

export const instant = false;
