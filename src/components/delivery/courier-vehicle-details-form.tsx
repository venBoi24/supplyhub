"use client";

import { useActionState, useState } from "react";

import { Field } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { SubmitButton } from "@/components/forms/submit-button";
import { courierVehicleStepAction } from "@/features/delivery/courier-onboarding-actions";
import {
  COURIER_VEHICLE_OWNER_TYPES,
  COURIER_VEHICLE_STEP_LIMITS,
  COURIER_VEHICLE_TYPES,
} from "@/features/delivery/courier-onboarding";
import { initialFormState } from "@/features/identity/form-state";
import { useT } from "@/i18n/client";

/**
 * Sections C and D's text answers, saved together because ownership is part of identifying the
 * vehicle. The owner-name field appears the moment a borrowed owner type is chosen — presentation
 * only: the server independently demands it and forbids it on a self-owned row.
 */
export function CourierVehicleDetailsForm({
  defaults,
}: {
  defaults: {
    vehicleType: string;
    vehicleMake: string;
    vehicleModel: string;
    vehiclePlateNumber: string;
    vehicleCountryCode: string;
    vehicleCapacityKg: string;
    vehicleOwnerType: string;
    vehicleOwnerName: string;
  };
}) {
  const t = useT();
  const [state, action] = useActionState(courierVehicleStepAction, initialFormState);
  const errors = state.fieldErrors;
  const kept = state.values;

  const value = (key: keyof typeof defaults) => kept?.[key] ?? defaults[key];
  const ownerType = value("vehicleOwnerType");
  // Seeded from the submitted answers, so even a no-JS error round trip shows the right field.
  const [borrowed, setBorrowed] = useState(
    ownerType === "OTHER_PERSON" || ownerType === "OTHER_COMPANY",
  );

  return (
    <form action={action} className="space-y-4">
      <FormMessage state={state} />

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={t("delivery.verification.vehicleTypeLabel")}
          htmlFor="courier-vehicle-type"
          error={errors?.vehicleType}
        >
          <Select
            id="courier-vehicle-type"
            name="vehicleType"
            defaultValue={value("vehicleType")}
            aria-invalid={errors?.vehicleType ? true : undefined}
          >
            <option value="">{t("common.selectPlaceholder")}</option>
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
            defaultValue={value("vehicleCountryCode")}
            minLength={2}
            maxLength={2}
            autoComplete="off"
            aria-invalid={errors?.vehicleCountryCode ? true : undefined}
          />
        </Field>

        <Field
          label={t("auth.vehicleMake")}
          htmlFor="courier-vehicle-make"
          error={errors?.vehicleMake}
        >
          <Input
            id="courier-vehicle-make"
            name="vehicleMake"
            defaultValue={value("vehicleMake")}
            minLength={COURIER_VEHICLE_STEP_LIMITS.make.min}
            maxLength={COURIER_VEHICLE_STEP_LIMITS.make.max}
            aria-invalid={errors?.vehicleMake ? true : undefined}
          />
        </Field>

        <Field
          label={t("auth.vehicleModel")}
          htmlFor="courier-vehicle-model"
          error={errors?.vehicleModel}
        >
          <Input
            id="courier-vehicle-model"
            name="vehicleModel"
            defaultValue={value("vehicleModel")}
            minLength={COURIER_VEHICLE_STEP_LIMITS.model.min}
            maxLength={COURIER_VEHICLE_STEP_LIMITS.model.max}
            aria-invalid={errors?.vehicleModel ? true : undefined}
          />
        </Field>

        <Field
          label={t("auth.vehiclePlateNumber")}
          htmlFor="courier-vehicle-plate"
          error={errors?.vehiclePlateNumber}
        >
          <Input
            id="courier-vehicle-plate"
            name="vehiclePlateNumber"
            defaultValue={value("vehiclePlateNumber")}
            minLength={COURIER_VEHICLE_STEP_LIMITS.plateNumber.min}
            maxLength={COURIER_VEHICLE_STEP_LIMITS.plateNumber.max}
            autoComplete="off"
            aria-invalid={errors?.vehiclePlateNumber ? true : undefined}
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
            min={0}
            max={COURIER_VEHICLE_STEP_LIMITS.capacityKgMax}
            defaultValue={value("vehicleCapacityKg")}
            aria-invalid={errors?.vehicleCapacityKg ? true : undefined}
          />
        </Field>
      </div>

      <Field
        label={t("delivery.verification.ownerTypeLabel")}
        htmlFor="courier-vehicle-owner-type"
        error={errors?.vehicleOwnerType}
      >
        <Select
          id="courier-vehicle-owner-type"
          name="vehicleOwnerType"
          defaultValue={ownerType}
          aria-invalid={errors?.vehicleOwnerType ? true : undefined}
          onChange={(event) =>
            setBorrowed(
              event.currentTarget.value === "OTHER_PERSON" ||
                event.currentTarget.value === "OTHER_COMPANY",
            )
          }
        >
          <option value="">{t("delivery.verification.chooseOwnerType")}</option>
          {COURIER_VEHICLE_OWNER_TYPES.map((type) => (
            <option key={type} value={type}>
              {t(`delivery.ownerTypes.${type}`)}
            </option>
          ))}
        </Select>
      </Field>

      {borrowed ? (
        <Field
          label={t("delivery.verification.ownerNameLabel")}
          htmlFor="courier-vehicle-owner-name"
          error={errors?.vehicleOwnerName}
        >
          <Input
            id="courier-vehicle-owner-name"
            name="vehicleOwnerName"
            defaultValue={value("vehicleOwnerName")}
            maxLength={120}
            autoComplete="off"
            aria-invalid={errors?.vehicleOwnerName ? true : undefined}
          />
        </Field>
      ) : null}

      <SubmitButton pendingLabel={t("common.saving")} variant="accent" size="sm" className="w-auto">
        {t("delivery.courierOnboarding.saveDetails")}
      </SubmitButton>
    </form>
  );
}
