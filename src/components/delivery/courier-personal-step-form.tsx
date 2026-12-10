"use client";

import { useActionState } from "react";

import { CourierStepActions } from "@/components/delivery/courier-step-actions";
import { Field } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { Input } from "@/components/ui/input";
import { courierPersonalStepAction } from "@/features/delivery/courier-onboarding-actions";
import { COURIER_PERSONAL_STEP_LIMITS } from "@/features/delivery/courier-onboarding";
import { initialFormState } from "@/features/identity/form-state";
import { useT } from "@/i18n/client";

/**
 * Page two: where the courier lives and who to call if something goes wrong on the road.
 *
 * Everything is pre-filled from the saved row, so returning to this page after a refresh shows the
 * answers rather than an empty form — the property the single-page wizard could not offer.
 */
export function CourierPersonalStepForm({
  defaults,
}: {
  defaults: {
    residentialAddress: string;
    dateOfBirth: string;
    emergencyContactName: string;
    emergencyContactPhone: string;
  };
}) {
  const t = useT();
  const [state, action] = useActionState(courierPersonalStepAction, initialFormState);
  const errors = state.fieldErrors;
  const kept = state.values;

  return (
    <form action={action} className="space-y-5">
      <FormMessage state={state} />

      <Field
        label={t("auth.residentialAddress")}
        htmlFor="courier-residential-address"
        error={errors?.residentialAddress}
      >
        <Input
          id="courier-residential-address"
          name="residentialAddress"
          defaultValue={kept?.residentialAddress ?? defaults.residentialAddress}
          required
          minLength={COURIER_PERSONAL_STEP_LIMITS.residentialAddress.min}
          maxLength={COURIER_PERSONAL_STEP_LIMITS.residentialAddress.max}
          autoComplete="street-address"
          aria-invalid={errors?.residentialAddress ? true : undefined}
          aria-describedby={
            errors?.residentialAddress ? "courier-residential-address-error" : undefined
          }
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={t("auth.dateOfBirth")}
          htmlFor="courier-date-of-birth"
          hint={t("common.optional")}
          error={errors?.dateOfBirth}
        >
          <Input
            id="courier-date-of-birth"
            name="dateOfBirth"
            type="date"
            defaultValue={kept?.dateOfBirth || defaults.dateOfBirth}
            max={new Date().toISOString().slice(0, 10)}
            aria-invalid={errors?.dateOfBirth ? true : undefined}
            aria-describedby={errors?.dateOfBirth ? "courier-date-of-birth-error" : undefined}
          />
        </Field>
        <Field
          label={t("auth.emergencyContactName")}
          htmlFor="courier-emergency-name"
          hint={t("common.optional")}
          error={errors?.emergencyContactName}
        >
          <Input
            id="courier-emergency-name"
            name="emergencyContactName"
            defaultValue={kept?.emergencyContactName ?? defaults.emergencyContactName}
            maxLength={COURIER_PERSONAL_STEP_LIMITS.emergencyContactName.max}
            autoComplete="name"
            aria-invalid={errors?.emergencyContactName ? true : undefined}
            aria-describedby={
              errors?.emergencyContactName ? "courier-emergency-name-error" : undefined
            }
          />
        </Field>
      </div>

      <Field
        label={t("auth.emergencyContactPhone")}
        htmlFor="courier-emergency-phone"
        hint={t("common.optional")}
        error={errors?.emergencyContactPhone}
      >
        <Input
          id="courier-emergency-phone"
          name="emergencyContactPhone"
          type="tel"
          defaultValue={kept?.emergencyContactPhone ?? defaults.emergencyContactPhone}
          maxLength={COURIER_PERSONAL_STEP_LIMITS.emergencyContactPhone.max}
          autoComplete="tel"
          aria-invalid={errors?.emergencyContactPhone ? true : undefined}
          aria-describedby={
            errors?.emergencyContactPhone ? "courier-emergency-phone-error" : undefined
          }
        />
      </Field>

      <CourierStepActions backHref="/courier/register/account" />
    </form>
  );
}
