"use client";

import { useActionState } from "react";

import { CourierStepActions } from "@/components/delivery/courier-step-actions";
import { Field } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { courierIdentityStepAction } from "@/features/delivery/courier-onboarding-actions";
import { COURIER_IDENTITY_STEP_LIMITS } from "@/features/delivery/courier-onboarding";
import { initialFormState } from "@/features/identity/form-state";
import { useT } from "@/i18n/client";

const DOCUMENT_ACCEPT = ".jpg,.jpeg,.png,.webp,.pdf";

/**
 * Page three: the identity capture that the review team cannot do without.
 *
 * A browser cannot restore a chosen file after a refresh, so when a document is already stored the
 * form says so instead of asking for the scan a second time. The field stays `required` only while
 * nothing is on record, which is the same rule `courierIdentityStepAction` enforces server-side.
 */
export function CourierIdentityStepForm({
  defaults,
  stored,
}: {
  defaults: { nationalIdNumber: string; drivingLicenceNumber: string; licenceClass: string };
  stored: { nationalId: boolean; drivingLicence: boolean };
}) {
  const t = useT();
  const [state, action] = useActionState(courierIdentityStepAction, initialFormState);
  const errors = state.fieldErrors;
  const storedDocumentHint = t("delivery.courierOnboarding.storedDocument");
  const kept = state.values;

  return (
    <form action={action} encType="multipart/form-data" className="space-y-5">
      <FormMessage state={state} />

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={t("auth.nationalIdNumber")}
          htmlFor="courier-national-id-number"
          hint={t("common.optional")}
          error={errors?.nationalIdNumber}
        >
          <Input
            id="courier-national-id-number"
            name="nationalIdNumber"
            defaultValue={kept?.nationalIdNumber ?? defaults.nationalIdNumber}
            maxLength={COURIER_IDENTITY_STEP_LIMITS.nationalIdNumber.max}
            aria-invalid={errors?.nationalIdNumber ? true : undefined}
            aria-describedby={
              errors?.nationalIdNumber ? "courier-national-id-number-error" : undefined
            }
          />
        </Field>
        <div className="space-y-4">
          <Field
            label={t("auth.nationalIdDocument")}
            htmlFor="courier-national-id"
            error={errors?.nationalId}
            hint={stored.nationalId ? storedDocumentHint : undefined}
          >
            <Input
              id="courier-national-id"
              name="nationalId"
              type="file"
              accept={DOCUMENT_ACCEPT}
              capture="environment"
              required={!stored.nationalId}
              aria-invalid={errors?.nationalId ? true : undefined}
              aria-describedby={errors?.nationalId ? "courier-national-id-error" : undefined}
            />
          </Field>
        </div>
      </div>

      <Notice tone="info" className="text-xs leading-5">
        {t("auth.courierDocumentsHint")}
      </Notice>

      {errors?.nationalId || errors?.drivingLicence ? (
        <Notice tone="warning" className="text-xs leading-5">
          {t("auth.documentsReattachNote")}
        </Notice>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={t("auth.drivingLicenceNumber")}
          htmlFor="courier-licence-number"
          hint={t("common.optional")}
          error={errors?.drivingLicenceNumber}
        >
          <Input
            id="courier-licence-number"
            name="drivingLicenceNumber"
            defaultValue={kept?.drivingLicenceNumber ?? defaults.drivingLicenceNumber}
            maxLength={COURIER_IDENTITY_STEP_LIMITS.licenceNumber.max}
            aria-invalid={errors?.drivingLicenceNumber ? true : undefined}
            aria-describedby={
              errors?.drivingLicenceNumber ? "courier-licence-number-error" : undefined
            }
          />
        </Field>
        <Field
          label={t("auth.licenceClass")}
          htmlFor="courier-licence-class"
          hint={t("common.optional")}
          error={errors?.licenceClass}
        >
          <Input
            id="courier-licence-class"
            name="licenceClass"
            defaultValue={kept?.licenceClass ?? defaults.licenceClass}
            maxLength={COURIER_IDENTITY_STEP_LIMITS.licenceClass.max}
            aria-invalid={errors?.licenceClass ? true : undefined}
            aria-describedby={errors?.licenceClass ? "courier-licence-class-error" : undefined}
          />
        </Field>
      </div>

      <Field
        label={t("auth.drivingLicenceDocument")}
        htmlFor="courier-driving-licence"
        hint={stored.drivingLicence ? storedDocumentHint : t("common.optional")}
        error={errors?.drivingLicence}
      >
        <Input
          id="courier-driving-licence"
          name="drivingLicence"
          type="file"
          accept={DOCUMENT_ACCEPT}
          capture="environment"
          aria-invalid={errors?.drivingLicence ? true : undefined}
          aria-describedby={errors?.drivingLicence ? "courier-driving-licence-error" : undefined}
        />
      </Field>

      <CourierStepActions backHref="/courier/register/personal" />
    </form>
  );
}
