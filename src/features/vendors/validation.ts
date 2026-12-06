import { z } from "zod";

import type { Translator } from "@/i18n/dictionary";

import { BUSINESS_TYPES } from "./onboarding";

/**
 * Server-boundary validation for the two data-entry steps of seller onboarding. The
 * storefront application form used to own these fields; moving them here keeps the
 * company step and the shop step independent, which is what stops the two forms
 * overwriting each other's `vendors.name`.
 */

const createTextField = (
  t: Translator,
  { min, max, requiredKey }: { min: number; max: number; requiredKey?: string },
) =>
  z
    .string()
    .trim()
    .min(min, {
      error: requiredKey ? t(requiredKey, { min }) : t("validation.minCharacters", { min }),
    })
    .max(max, { error: t("validation.maxCharacters", { max }) });

export const createCompanyStepSchema = (t: Translator) =>
  z.object({
    companyName: createTextField(t, {
      min: 2,
      max: 100,
      requiredKey: "validation.objectNameRequired",
    }),
    businessType: z.enum(BUSINESS_TYPES, { error: t("validation.chooseBusinessType") }),
    businessTypeOther: z
      .string()
      .trim()
      .max(80, { error: t("validation.maxCharacters", { max: 80 }) })
      .default(""),
    businessDescription: createTextField(t, {
      min: 2,
      max: 2000,
      requiredKey: "validation.describeBusinessMin",
    }),
    additionalDetails: z
      .string()
      .trim()
      .max(2000, { error: t("validation.maxCharacters", { max: 2000 }) })
      .default(""),
    departmentIds: z
      .array(z.uuid())
      .min(1, { error: t("validation.chooseDepartment") })
      .max(20, { error: t("validation.maxDepartments", { max: 20 }) }),
  });

export const createShopStepSchema = (t: Translator) =>
  z
    .object({
      shopName: createTextField(t, {
        min: 2,
        max: 100,
        requiredKey: "validation.objectNameRequired",
      }),
      shopSlug: z.preprocess(
        (value) => (typeof value === "string" ? value.trim().toLowerCase() : value),
        z
          .string()
          .min(3, { error: t("validation.minCharacters", { min: 3 }) })
          .max(64, { error: t("validation.maxCharacters", { max: 64 }) })
          .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { error: t("validation.slugFormat") }),
      ),
      shopPhone: z
        .string()
        .trim()
        .min(7, { error: t("validation.phoneWithCountryCode") })
        .max(24, { error: t("validation.maxCharacters", { max: 24 }) })
        .transform((value, context) => {
          const compact = value.replace(/[\s().-]/g, "");
          let digits = compact.replace(/\D/g, "");
          if (!compact.startsWith("+") && digits.startsWith("00")) {
            digits = digits.slice(2);
          } else if (!compact.startsWith("+") && digits.startsWith("0") && digits.length === 10) {
            digits = `255${digits.slice(1)}`;
          }
          if (!/^\d{7,15}$/.test(digits)) {
            context.addIssue({ code: "custom", message: t("validation.phoneDigits") });
            return z.NEVER;
          }
          return `+${digits}`;
        }),
      shopDescription: createTextField(t, {
        min: 20,
        max: 1000,
        requiredKey: "validation.studioDescriptionMin",
      }),
      address: z
        .string()
        .trim()
        .max(500, { error: t("validation.maxCharacters", { max: 500 }) })
        .default(""),
      latitude: z.string().trim().default(""),
      longitude: z.string().trim().default(""),
    })
    .superRefine((value, context) => {
      // The map writes both numbers or neither; a lone coordinate would be incomplete.
      if (value.latitude.length > 0 !== value.longitude.length > 0) {
        context.addIssue({
          code: "custom",
          path: ["latitude"],
          message: t("validation.mapCoordinatesPair"),
        });
      }
    });

export type CompanyStepInput = z.infer<ReturnType<typeof createCompanyStepSchema>>;
export type ShopStepInput = z.infer<ReturnType<typeof createShopStepSchema>>;
