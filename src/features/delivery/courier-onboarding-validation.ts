import { z } from "zod";

import type { Translator } from "@/i18n/dictionary";
import {
  createEmailField,
  createNameField,
  createOptionalIsoDateField,
  createPasswordField,
  createPhoneNumberSchema,
  createPlateNumberField,
  createVehicleCountryCodeField,
} from "@/features/identity/validation";
import {
  COURIER_AVAILABILITY_PREFERENCES,
  COURIER_VEHICLE_OWNER_TYPES,
  COURIER_VEHICLE_TYPES,
} from "@/features/delivery/courier-onboarding";

/**
 * One Zod schema per courier registration page. Every field reuses the same factory the shared
 * sign-up schema uses, so a rule cannot say "12 characters" on one page and "8" on another. Each
 * schema validates only its own step: that is what makes Continue refuse a bad password on the
 * account page instead of after four more pages of typing.
 */

const optionalText = (t: Translator, max: number) =>
  z.preprocess(
    (value) => {
      const text = typeof value === "string" ? value.trim() : "";
      return text === "" ? undefined : text;
    },
    z
      .string()
      .max(max, { error: t("validation.maxCharacters", { max }) })
      .optional(),
  );

export const createCourierAccountStepSchema = (t: Translator) =>
  z
    .object({
      name: createNameField(t),
      email: createEmailField(t),
      phone: createPhoneNumberSchema(t),
      legalName: z
        .string()
        .trim()
        .min(2, { error: t("validation.minCharacters", { min: 2 }) })
        .max(160, { error: t("validation.maxCharacters", { max: 160 }) }),
      region: z
        .string()
        .trim()
        .min(2, { error: t("validation.regionRequired") })
        .max(80, { error: t("validation.maxCharacters", { max: 80 }) }),
      district: z
        .string()
        .trim()
        .min(2, { error: t("validation.districtRequired") })
        .max(80, { error: t("validation.maxCharacters", { max: 80 }) }),
      password: createPasswordField(t),
      confirmPassword: z
        .string()
        .min(1, { error: t("validation.passwordRequired") })
        .max(128, { error: t("validation.maxCharacters", { max: 128 }) }),
    })
    .refine((value) => value.password === value.confirmPassword, {
      path: ["confirmPassword"],
      error: t("validation.passwordsDoNotMatch"),
    });

/** A signed-in customer already has credentials, so this page only opens the courier file. */
export const createCourierProfileStartStepSchema = (t: Translator) =>
  z.object({
    legalName: z
      .string()
      .trim()
      .min(2, { error: t("validation.minCharacters", { min: 2 }) })
      .max(160, { error: t("validation.maxCharacters", { max: 160 }) }),
    phone: createPhoneNumberSchema(t),
    region: z
      .string()
      .trim()
      .min(2, { error: t("validation.regionRequired") })
      .max(80, { error: t("validation.maxCharacters", { max: 80 }) }),
    district: z
      .string()
      .trim()
      .min(2, { error: t("validation.districtRequired") })
      .max(80, { error: t("validation.maxCharacters", { max: 80 }) }),
  });

export const createCourierPersonalStepSchema = (t: Translator) =>
  z.object({
    residentialAddress: z
      .string()
      .trim()
      .min(5, { error: t("validation.residentialAddressRequired") })
      .max(400, { error: t("validation.maxCharacters", { max: 400 }) }),
    dateOfBirth: createOptionalIsoDateField(t),
    emergencyContactName: optionalText(t, 160),
    emergencyContactPhone: optionalText(t, 20),
  });

export const createCourierIdentityStepSchema = (t: Translator) =>
  z.object({
    nationalIdNumber: optionalText(t, 40),
    drivingLicenceNumber: optionalText(t, 40),
    licenceClass: optionalText(t, 24),
  });

/**
 * Every vehicle answer is mandatory: the review pack has to identify the vehicle, so an unnamed or
 * unplated row is undecidable. Capacity and country keep their friendlier rules.
 */
export const createCourierVehicleStepSchema = (t: Translator) =>
  z
    .object({
      vehicleType: z.enum(COURIER_VEHICLE_TYPES, { error: t("validation.chooseVehicleType") }),
      vehicleMake: z
        .string()
        .trim()
        .min(2, { error: t("validation.minCharacters", { min: 2 }) })
        .max(80, { error: t("validation.maxCharacters", { max: 80 }) }),
      vehicleModel: z
        .string()
        .trim()
        .min(2, { error: t("validation.minCharacters", { min: 2 }) })
        .max(80, { error: t("validation.maxCharacters", { max: 80 }) }),
      vehiclePlateNumber: createPlateNumberField(t),
      vehicleCountryCode: createVehicleCountryCodeField(t),
      vehicleCapacityKg: z.preprocess(
        (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
        z.coerce
          .number({ error: t("validation.numberRequired") })
          .positive({ error: t("validation.capacityMustBePositive") })
          .max(100000, { error: t("validation.maxCharacters", { max: 100000 }) })
          .optional(),
      ),
      vehicleOwnerType: z.enum(COURIER_VEHICLE_OWNER_TYPES, {
        error: t("validation.chooseOwnerType"),
      }),
      vehicleOwnerName: optionalText(t, 120),
    })
    // Ownership decides whether an owner name belongs on the row at all: a courier's own vehicle
    // must not carry one, and a borrowed vehicle cannot be authorised without naming its owner.
    .superRefine((value, ctx) => {
      const borrowed =
        value.vehicleOwnerType === "OTHER_PERSON" || value.vehicleOwnerType === "OTHER_COMPANY";

      if (borrowed && !value.vehicleOwnerName) {
        ctx.addIssue({
          code: "custom",
          path: ["vehicleOwnerName"],
          message: t("validation.ownerNameRequired"),
        });
      }
      if (!borrowed && value.vehicleOwnerName) {
        ctx.addIssue({
          code: "custom",
          path: ["vehicleOwnerName"],
          message: t("validation.ownerNameNotAllowed"),
        });
      }
    });

export const createCourierServiceStepSchema = (t: Translator) =>
  z.object({
    region: z
      .string()
      .trim()
      .min(2, { error: t("validation.regionRequired") })
      .max(80, { error: t("validation.maxCharacters", { max: 80 }) }),
    district: z
      .string()
      .trim()
      .min(2, { error: t("validation.districtRequired") })
      .max(80, { error: t("validation.maxCharacters", { max: 80 }) }),
    availabilityPreference: z.preprocess(
      (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
      z
        .enum(COURIER_AVAILABILITY_PREFERENCES, {
          error: t("validation.chooseAvailabilityPreference"),
        })
        .optional(),
    ),
    serviceAreas: optionalText(t, 600),
    experienceNote: optionalText(t, 1000),
  });
