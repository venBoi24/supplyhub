import { z } from "zod";

import type { Translator } from "@/i18n/dictionary";

import { BUSINESS_TYPES, COMPANY_STEP_LIMITS, SHOP_STEP_LIMITS } from "./onboarding";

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
  z
    .object({
      companyName: createTextField(t, {
        min: COMPANY_STEP_LIMITS.companyName.min,
        max: COMPANY_STEP_LIMITS.companyName.max,
        requiredKey: "validation.objectNameRequired",
      }),
      businessType: z.enum(BUSINESS_TYPES, { error: t("validation.chooseBusinessType") }),
      businessTypeOther: z
        .string()
        .trim()
        .max(COMPANY_STEP_LIMITS.businessTypeOther.max, {
          error: t("validation.maxCharacters", { max: COMPANY_STEP_LIMITS.businessTypeOther.max }),
        })
        .default(""),
      businessDescription: createTextField(t, {
        min: COMPANY_STEP_LIMITS.businessDescription.min,
        max: COMPANY_STEP_LIMITS.businessDescription.max,
        requiredKey: "validation.describeBusinessMin",
      }),
      additionalDetails: z
        .string()
        .trim()
        .max(COMPANY_STEP_LIMITS.additionalDetails.max, {
          error: t("validation.maxCharacters", { max: COMPANY_STEP_LIMITS.additionalDetails.max }),
        })
        .default(""),
      // "Products/services offered" is the category selection: the schema has no free-text column
      // for it, so a seller picks the departments they intend to sell in and step three can rename
      // the shop without touching this list.
      departmentIds: z
        .array(z.uuid())
        .min(COMPANY_STEP_LIMITS.departments.min, { error: t("validation.chooseCategories") })
        .max(COMPANY_STEP_LIMITS.departments.max, {
          error: t("validation.maxDepartments", { max: COMPANY_STEP_LIMITS.departments.max }),
        }),
    })
    .superRefine((value, context) => {
      // "Other" is only an answer if the seller says what it is. The column an administrator reads
      // gets the free text, so an empty box would store the bare word "Other" as a business type —
      // and the form only shows this field for that one choice.
      if (value.businessType === "Other" && value.businessTypeOther.length === 0) {
        context.addIssue({
          code: "custom",
          path: ["businessTypeOther"],
          message: t("validation.specifyBusinessType"),
        });
      }
    });

export const createShopStepSchema = (t: Translator) =>
  z
    .object({
      shopName: createTextField(t, {
        min: SHOP_STEP_LIMITS.shopName.min,
        max: SHOP_STEP_LIMITS.shopName.max,
        requiredKey: "validation.objectNameRequired",
      }),
      shopSlug: z.preprocess(
        (value) => (typeof value === "string" ? value.trim().toLowerCase() : value),
        z
          .string()
          .min(SHOP_STEP_LIMITS.shopSlug.min, {
            error: t("validation.minCharacters", { min: SHOP_STEP_LIMITS.shopSlug.min }),
          })
          .max(SHOP_STEP_LIMITS.shopSlug.max, {
            error: t("validation.maxCharacters", { max: SHOP_STEP_LIMITS.shopSlug.max }),
          })
          .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { error: t("validation.slugFormat") }),
      ),
      shopPhone: z
        .string()
        .trim()
        .min(SHOP_STEP_LIMITS.shopPhone.min, {
          error: t("validation.phoneWithCountryCode"),
        })
        .max(SHOP_STEP_LIMITS.shopPhone.max, {
          error: t("validation.maxCharacters", { max: SHOP_STEP_LIMITS.shopPhone.max }),
        })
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
        min: SHOP_STEP_LIMITS.shopDescription.min,
        max: SHOP_STEP_LIMITS.shopDescription.max,
        requiredKey: "validation.studioDescriptionMin",
      }),
      address: z
        .string()
        .trim()
        .max(SHOP_STEP_LIMITS.address.max, {
          error: t("validation.maxCharacters", { max: SHOP_STEP_LIMITS.address.max }),
        })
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

/**
 * Draft rules for the auto-save channel, one per step.
 *
 * A draft is typed text on its way to the database, so these schemas refuse only what the column
 * cannot hold — a value over the column's ceiling, an id that is not a uuid, a coordinate outside
 * the earth. Nothing is required and no minimum applies, because a seller who has typed four
 * characters of a description that needs twenty has still written something worth keeping. The
 * authoritative `Continue` submit runs the full step schema above, and that is what completes the
 * step.
 *
 * Empty and missing mean the same thing here: leave the stored column alone. Clearing a field is
 * the completed save's job, never a keystroke's.
 */
const draftText = (t: Translator, max: number) =>
  z
    .string()
    .trim()
    .max(max, { error: t("validation.maxCharacters", { max }) })
    .optional();

const draftCoordinates = (t: Translator) =>
  z
    .string()
    .trim()
    .refine(
      (value) => {
        if (value.length === 0) return true;
        const parsed = Number(value);
        return Number.isFinite(parsed) && Math.abs(parsed) <= 180;
      },
      { error: t("validation.mapCoordinatesPair") },
    )
    .optional();

export const createCompanyDraftSchema = (t: Translator) =>
  z.object({
    companyName: draftText(t, COMPANY_STEP_LIMITS.companyName.max),
    // An unknown business type is not "half-typed", it is a scripted payload, so it is refused
    // rather than written into the column an administrator reads.
    businessType: z.union([z.enum(BUSINESS_TYPES), z.literal("")]).optional(),
    businessTypeOther: draftText(t, COMPANY_STEP_LIMITS.businessTypeOther.max),
    businessDescription: draftText(t, COMPANY_STEP_LIMITS.businessDescription.max),
    additionalDetails: draftText(t, COMPANY_STEP_LIMITS.additionalDetails.max),
    departmentIds: z
      .array(z.uuid())
      .max(COMPANY_STEP_LIMITS.departments.max, {
        error: t("validation.maxDepartments", { max: COMPANY_STEP_LIMITS.departments.max }),
      })
      .optional(),
  });

export const createShopDraftSchema = (t: Translator) =>
  z.object({
    shopName: draftText(t, SHOP_STEP_LIMITS.shopName.max),
    // The handle is deliberately absent. It is unique, it is part of a live URL, and a half-typed
    // slug would claim it long before the seller has finished typing the shop name; the form
    // derives it from the name, which is what gets persisted.
    shopPhone: draftText(t, SHOP_STEP_LIMITS.shopPhone.max),
    shopDescription: draftText(t, SHOP_STEP_LIMITS.shopDescription.max),
    address: draftText(t, SHOP_STEP_LIMITS.address.max),
    latitude: draftCoordinates(t),
    longitude: draftCoordinates(t),
  });

export type CompanyStepInput = z.infer<ReturnType<typeof createCompanyStepSchema>>;
export type ShopStepInput = z.infer<ReturnType<typeof createShopStepSchema>>;
export type CompanyDraftInput = z.infer<ReturnType<typeof createCompanyDraftSchema>>;
export type ShopDraftInput = z.infer<ReturnType<typeof createShopDraftSchema>>;
