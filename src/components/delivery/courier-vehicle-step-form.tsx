"use client";

import { useActionState } from "react";

import { CourierStepActions } from "@/components/delivery/courier-step-actions";
import { Field } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { Select } from "@/components/ui/select";
import { courierVehicleStepAction } from "@/features/delivery/courier-onboarding-actions";
import {
  COURIER_VEHICLE_STEP_LIMITS,
  COURIER_VEHICLE_TYPES,
} from "@/features/delivery/courier-onboarding";
import { initialFormState } from "@/features/identity/form-state";
import { useT } from "@/i18n/client";

const DOCUMENT_ACCEPT = ".jpg,.jpeg,.png,.webp,.pdf";

export interface CourierVehicleDefaults {
  vehicleType: string;
  vehicleMake: string;
  vehicleModel: string;
  vehiclePlateNumber: string;
  vehicleCountryCode: string;
  vehicleCapacityKg: string;
}

/**
 * Page four: the vehicle the applicant delivers with.
 *
 * Re-saving replaces the live vehicle row instead of adding a second one, because
 * `delivery_vehicles` holds a unique `(countryCode, plateNumber)` pair and a courier registering
 * should not be able to lock themselves out of their own plate by correcting a typo.
 */
export function CourierVehicleStepForm({
  defaults,
  stored,
}: {
  defaults: CourierVehicleDefaults;
  stored: { photo: boolean; registration: boolean };
}) {
  const t = useT();
  const [state, action] = useActionState(courierVehicleStepAction, initialFormState);
  const errors = state.fieldErrors;
  const kept = state.values;

  return (
    <form action={action} encType="multipart/form-data" className="space-y-5">
      <FormMessage state={state} />

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={t("auth.vehicleType")}
          htmlFor="courier-vehicle-type"
          error={errors?.vehicleType}
        >
          <Select
            id="courier-vehicle-type"
            name="vehicleType"
            defaultValue={kept?.vehicleType || defaults.vehicleType}
            required
            aria-invalid={errors?.vehicleType ? true : undefined}
            aria-describedby={errors?.vehicleType ? "courier-vehicle-type-error" : undefined}
          >
            <option value="">{t("auth.chooseVehicleType")}</option>
            {COURIER_VEHICLE_TYPES.map((type) => (
              <option key={type} value={type}>
                {t(`delivery.statuses.vehicle.${type}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label={t("auth.vehicleCountryCode")}
          htmlFor="courier-vehicle-country"
          error={errors?.vehicleCountryCode}
        >
          <Input
            id="courier-vehicle-country"
            name="vehicleCountryCode"
            defaultValue={kept?.vehicleCountryCode || defaults.vehicleCountryCode || "TZ"}
            required
            minLength={2}
            maxLength={2}
            pattern="[A-Za-z]{2}"
            title={t("validation.countryCodeFormat")}
            aria-invalid={errors?.vehicleCountryCode ? true : undefined}
            aria-describedby={
              errors?.vehicleCountryCode ? "courier-vehicle-country-error" : undefined
            }
          />
        </Field>
        <Field
          label={t("auth.vehicleMake")}
          htmlFor="courier-vehicle-make"
          hint={t("common.optional")}
          error={errors?.vehicleMake}
        >
          <Input
            id="courier-vehicle-make"
            name="vehicleMake"
            defaultValue={kept?.vehicleMake ?? defaults.vehicleMake}
            maxLength={COURIER_VEHICLE_STEP_LIMITS.make.max}
            aria-invalid={errors?.vehicleMake ? true : undefined}
            aria-describedby={errors?.vehicleMake ? "courier-vehicle-make-error" : undefined}
          />
        </Field>
        <Field
          label={t("auth.vehicleModel")}
          htmlFor="courier-vehicle-model"
          hint={t("common.optional")}
          error={errors?.vehicleModel}
        >
          <Input
            id="courier-vehicle-model"
            name="vehicleModel"
            defaultValue={kept?.vehicleModel ?? defaults.vehicleModel}
            maxLength={COURIER_VEHICLE_STEP_LIMITS.model.max}
            aria-invalid={errors?.vehicleModel ? true : undefined}
            aria-describedby={errors?.vehicleModel ? "courier-vehicle-model-error" : undefined}
          />
        </Field>
        <Field
          label={t("auth.vehiclePlateNumber")}
          htmlFor="courier-vehicle-plate"
          hint={t("common.optional")}
          error={errors?.vehiclePlateNumber}
        >
          <Input
            id="courier-vehicle-plate"
            name="vehiclePlateNumber"
            defaultValue={kept?.vehiclePlateNumber ?? defaults.vehiclePlateNumber}
            maxLength={COURIER_VEHICLE_STEP_LIMITS.plateNumber.max}
            autoComplete="off"
            aria-invalid={errors?.vehiclePlateNumber ? true : undefined}
            aria-describedby={
              errors?.vehiclePlateNumber ? "courier-vehicle-plate-error" : undefined
            }
          />
        </Field>
        <Field
          label={t("auth.vehicleCapacityKg")}
          htmlFor="courier-vehicle-capacity"
          hint={t("common.optional")}
          error={errors?.vehicleCapacityKg}
        >
          <Input
            id="courier-vehicle-capacity"
            name="vehicleCapacityKg"
            type="number"
            inputMode="decimal"
            defaultValue={kept?.vehicleCapacityKg || defaults.vehicleCapacityKg}
            min={0.1}
            step="0.01"
            max={COURIER_VEHICLE_STEP_LIMITS.capacityKgMax}
            aria-invalid={errors?.vehicleCapacityKg ? true : undefined}
            aria-describedby={
              errors?.vehicleCapacityKg ? "courier-vehicle-capacity-error" : undefined
            }
          />
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={t("auth.vehiclePhoto")}
          htmlFor="courier-vehicle-photo"
          hint={
            stored.photo ? t("delivery.courierOnboarding.storedDocument") : t("common.optional")
          }
          error={errors?.vehiclePhoto}
        >
          <Input
            id="courier-vehicle-photo"
            name="vehiclePhoto"
            type="file"
            accept={DOCUMENT_ACCEPT}
            capture="environment"
            aria-invalid={errors?.vehiclePhoto ? true : undefined}
            aria-describedby={errors?.vehiclePhoto ? "courier-vehicle-photo-error" : undefined}
          />
        </Field>
        <Field
          label={t("auth.vehicleRegistrationDocument")}
          htmlFor="courier-vehicle-registration"
          hint={
            stored.registration
              ? t("delivery.courierOnboarding.storedDocument")
              : t("common.optional")
          }
          error={errors?.vehicleRegistration}
        >
          <Input
            id="courier-vehicle-registration"
            name="vehicleRegistration"
            type="file"
            accept={DOCUMENT_ACCEPT}
            capture="environment"
            aria-invalid={errors?.vehicleRegistration ? true : undefined}
            aria-describedby={
              errors?.vehicleRegistration ? "courier-vehicle-registration-error" : undefined
            }
          />
        </Field>
      </div>

      <Notice tone="info" className="text-xs leading-5">
        {t("auth.courierDocumentsHint")}
      </Notice>

      {errors?.vehiclePhoto || errors?.vehicleRegistration ? (
        <Notice tone="warning" className="text-xs leading-5">
          {t("auth.documentsReattachNote")}
        </Notice>
      ) : null}

      <CourierStepActions backHref="/courier/register/identity" />
    </form>
  );
}
