"use client";

import { useActionState } from "react";

import { CourierStepActions } from "@/components/delivery/courier-step-actions";
import { Field, Textarea } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { Select } from "@/components/ui/select";
import { courierServiceStepAction } from "@/features/delivery/courier-onboarding-actions";
import {
  COURIER_AVAILABILITY_PREFERENCES,
  COURIER_SERVICE_STEP_LIMITS,
} from "@/features/delivery/courier-onboarding";
import { initialFormState } from "@/features/identity/form-state";
import { useT } from "@/i18n/client";

/**
 * Page five: coverage. The home region and district are pre-filled from the account page and always
 * count as one covered area, so this step can never leave an applicant with an empty service list
 * that the completion rule would then refuse.
 */
export function CourierServiceStepForm({
  defaults,
  areaLines,
}: {
  defaults: {
    region: string;
    district: string;
    availabilityPreference: string;
    experienceNote: string;
  };
  areaLines: string;
}) {
  const t = useT();
  const [state, action] = useActionState(courierServiceStepAction, initialFormState);
  const errors = state.fieldErrors;
  const kept = state.values;

  return (
    <form action={action} className="space-y-5">
      <FormMessage state={state} />

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={t("auth.serviceRegion")}
          htmlFor="courier-service-region"
          error={errors?.region}
        >
          <Input
            id="courier-service-region"
            name="region"
            defaultValue={kept?.region ?? defaults.region}
            required
            minLength={2}
            maxLength={80}
            aria-invalid={errors?.region ? true : undefined}
            aria-describedby={errors?.region ? "courier-service-region-error" : undefined}
          />
        </Field>
        <Field
          label={t("auth.serviceDistrict")}
          htmlFor="courier-service-district"
          error={errors?.district}
        >
          <Input
            id="courier-service-district"
            name="district"
            defaultValue={kept?.district ?? defaults.district}
            required
            minLength={2}
            maxLength={80}
            aria-invalid={errors?.district ? true : undefined}
            aria-describedby={errors?.district ? "courier-service-district-error" : undefined}
          />
        </Field>
        <Field
          label={t("auth.availabilityPreference")}
          htmlFor="courier-availability"
          hint={t("common.optional")}
          error={errors?.availabilityPreference}
        >
          <Select
            id="courier-availability"
            name="availabilityPreference"
            defaultValue={kept?.availabilityPreference || defaults.availabilityPreference}
            aria-invalid={errors?.availabilityPreference ? true : undefined}
            aria-describedby={
              errors?.availabilityPreference ? "courier-availability-error" : undefined
            }
          >
            <option value="">{t("common.select")}</option>
            {COURIER_AVAILABILITY_PREFERENCES.map((value) => (
              <option key={value} value={value}>
                {t(`auth.availability${value.charAt(0)}${value.slice(1).toLowerCase()}`)}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <Field
        label={t("auth.courierServiceAreas")}
        htmlFor="courier-service-areas"
        hint={t("auth.courierServiceAreasHint")}
        error={errors?.serviceAreas}
      >
        <Textarea
          id="courier-service-areas"
          name="serviceAreas"
          defaultValue={kept?.serviceAreas ?? areaLines}
          maxLength={COURIER_SERVICE_STEP_LIMITS.serviceAreas.max}
          className="min-h-28"
          aria-invalid={errors?.serviceAreas ? true : undefined}
          aria-describedby={errors?.serviceAreas ? "courier-service-areas-error" : undefined}
        />
        <p className="text-xs leading-5 text-muted-foreground">
          {t("delivery.courierOnboarding.serviceAreaLimit", {
            max: String(COURIER_SERVICE_STEP_LIMITS.serviceAreaLines),
          })}
        </p>
      </Field>

      <Field
        label={t("auth.courierExperienceNote")}
        htmlFor="courier-experience"
        hint={t("common.optional")}
        error={errors?.experienceNote}
      >
        <Textarea
          id="courier-experience"
          name="experienceNote"
          defaultValue={kept?.experienceNote ?? defaults.experienceNote}
          maxLength={COURIER_SERVICE_STEP_LIMITS.experienceNote.max}
          className="min-h-24"
          aria-invalid={errors?.experienceNote ? true : undefined}
          aria-describedby={errors?.experienceNote ? "courier-experience-error" : undefined}
        />
      </Field>

      <Notice tone="info" className="text-xs leading-5">
        {t("delivery.courierOnboarding.homeRegionNote")}
      </Notice>

      <CourierStepActions backHref="/courier/register/verification" />
    </form>
  );
}
