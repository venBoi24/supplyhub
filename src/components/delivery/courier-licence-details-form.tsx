"use client";

import { useActionState } from "react";

import { Field } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/forms/submit-button";
import { courierLicenceDetailsAction } from "@/features/delivery/courier-onboarding-actions";
import { COURIER_IDENTITY_STEP_LIMITS } from "@/features/delivery/courier-onboarding";
import { initialFormState } from "@/features/identity/form-state";
import { useT } from "@/i18n/client";

/**
 * Section B's text answers: the National ID number and the licence pair.
 *
 * These live on the profile row, so this form saves them and nothing else — the captures are
 * separate cards with their own upload path. The licence fields are demanded only for motorised
 * vehicles, which the server decides from the saved vehicle type; the hint says so honestly rather
 * than hiding fields the review may still want.
 */
export function CourierLicenceDetailsForm({
  defaults,
  licenceRequired,
}: {
  defaults: {
    nationalIdNumber: string;
    drivingLicenceNumber: string;
    licenceClass: string;
  };
  licenceRequired: boolean;
}) {
  const t = useT();
  const [state, action] = useActionState(courierLicenceDetailsAction, initialFormState);
  const errors = state.fieldErrors;
  const kept = state.values;

  return (
    <form action={action} className="space-y-4">
      <FormMessage state={state} />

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
          autoComplete="off"
          aria-invalid={errors?.nationalIdNumber ? true : undefined}
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={t("auth.drivingLicenceNumber")}
          htmlFor="courier-licence-number"
          hint={
            licenceRequired ? t("delivery.verification.licenceRequiredHint") : t("common.optional")
          }
          error={errors?.drivingLicenceNumber}
        >
          <Input
            id="courier-licence-number"
            name="drivingLicenceNumber"
            defaultValue={kept?.drivingLicenceNumber ?? defaults.drivingLicenceNumber}
            maxLength={COURIER_IDENTITY_STEP_LIMITS.licenceNumber.max}
            autoComplete="off"
            aria-invalid={errors?.drivingLicenceNumber ? true : undefined}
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
            autoComplete="off"
            aria-invalid={errors?.licenceClass ? true : undefined}
          />
        </Field>
      </div>

      <SubmitButton pendingLabel={t("common.saving")} variant="accent" size="sm" className="w-auto">
        {t("delivery.courierOnboarding.saveDetails")}
      </SubmitButton>
    </form>
  );
}
