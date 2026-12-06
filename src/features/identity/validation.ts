import { z } from "zod";

import { defaultTranslator, type Translator } from "@/i18n/dictionary";
import { ACCOUNT_TOKEN_PATTERN, SIGN_IN_OTP_PATTERN } from "@/lib/security/token-format";

const normalizeEmail = (value: unknown) =>
  typeof value === "string" ? value.trim().toLowerCase() : value;

/**
 * Schema factories take a translator so server actions can emit field errors in
 * the visitor's selected locale. The module-level `*Schema` consts below are the
 * same factories bound to English; every consumer that does not yet thread a
 * request locale through keeps importing them unchanged.
 */
export const createEmailField = (t: Translator) =>
  z.preprocess(
    normalizeEmail,
    z
      .email({ error: t("validation.emailInvalid") })
      .max(254, { error: t("validation.emailTooLong") }),
  );

export const createPasswordField = (t: Translator) =>
  z
    .string()
    .min(12, { error: t("validation.minCharacters", { min: 12 }) })
    .max(128, { error: t("validation.maxCharacters", { max: 128 }) });

export const createPhoneNumberSchema = (t: Translator) =>
  z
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
        context.addIssue({
          code: "custom",
          message: t("validation.phoneDigits"),
        });
        return z.NEVER;
      }
      return `+${digits}`;
    });

const createOptionalPhoneNumberSchema = (t: Translator) =>
  z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    createPhoneNumberSchema(t).optional(),
  );

const createNameField = (t: Translator) =>
  z
    .string()
    .trim()
    .min(2, { error: t("validation.minCharacters", { min: 2 }) })
    .max(80, { error: t("validation.maxCharacters", { max: 80 }) });

const createAccountTokenField = (t: Translator) =>
  z.string().regex(ACCOUNT_TOKEN_PATTERN, { error: t("validation.linkInvalid") });

export const createSignInSchema = (t: Translator) =>
  z.object({
    email: createEmailField(t),
    password: z
      .string()
      .min(1, { error: t("validation.passwordRequired") })
      .max(128),
    next: z.string().max(512).optional(),
  });

const createOptionalIsoDateField = (t: Translator) =>
  z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, { error: t("validation.dateOfBirthInvalid") })
      .refine(
        (value) => {
          const parsed = new Date(`${value}T00:00:00.000Z`);
          return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
        },
        { error: t("validation.dateOfBirthInvalid") },
      )
      .refine((value) => new Date(`${value}T00:00:00.000Z`) <= new Date(), {
        error: t("validation.dateOfBirthFuture"),
      })
      .optional(),
  );

const createOptionalPlateNumberField = (t: Translator) =>
  z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z
      .string()
      .trim()
      .max(24, { error: t("validation.maxCharacters", { max: 24 }) })
      .transform((value) => value.toUpperCase())
      .optional(),
  );

const createVehicleCountryCodeField = (t: Translator) =>
  z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? "TZ" : value),
    z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{2}$/, { error: t("validation.countryCodeFormat") })
      .default("TZ"),
  );

const COURIER_VEHICLE_TYPES = ["BICYCLE", "MOTORCYCLE", "CAR", "VAN", "TRUCK", "OTHER"] as const;

export const createSignUpSchema = (t: Translator) =>
  z
    .object({
      name: createNameField(t),
      email: createEmailField(t),
      phone: createOptionalPhoneNumberSchema(t),
      accountType: z.enum(["BUYER", "SELLER", "COURIER"], {
        error: t("validation.chooseAccountType"),
      }),
      password: createPasswordField(t),
      confirmPassword: z.string().max(128),
      // Courier-only fields. They are ignored for buyer and seller accounts and
      // become mandatory in the refinement below.
      legalName: z
        .string()
        .trim()
        .max(160, { error: t("validation.maxCharacters", { max: 160 }) })
        .optional(),
      dateOfBirth: createOptionalIsoDateField(t),
      residentialAddress: z
        .string()
        .trim()
        .max(400, { error: t("validation.maxCharacters", { max: 400 }) })
        .optional(),
      region: z
        .string()
        .trim()
        .max(80, { error: t("validation.maxCharacters", { max: 80 }) })
        .optional(),
      district: z
        .string()
        .trim()
        .max(80, { error: t("validation.maxCharacters", { max: 80 }) })
        .optional(),
      experienceNote: z
        .string()
        .trim()
        .max(1000, { error: t("validation.maxCharacters", { max: 1000 }) })
        .optional(),
      drivingLicenceNumber: z
        .string()
        .trim()
        .max(40, { error: t("validation.maxCharacters", { max: 40 }) })
        .optional(),
      availabilityPreference: z.preprocess(
        (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
        z
          .enum(["ANY", "WEEKDAYS", "WEEKENDS", "EVENINGS"], {
            error: t("validation.chooseAvailabilityPreference"),
          })
          .optional(),
      ),
      serviceAreas: z
        .string()
        .trim()
        .max(600, { error: t("validation.maxCharacters", { max: 600 }) })
        .optional(),
      emergencyContactName: z
        .string()
        .trim()
        .max(160, { error: t("validation.maxCharacters", { max: 160 }) })
        .optional(),
      emergencyContactPhone: z
        .string()
        .trim()
        .max(20, { error: t("validation.maxCharacters", { max: 20 }) })
        .optional(),
      nationalIdNumber: z
        .string()
        .trim()
        .max(40, { error: t("validation.maxCharacters", { max: 40 }) })
        .optional(),
      licenceClass: z
        .string()
        .trim()
        .max(24, { error: t("validation.maxCharacters", { max: 24 }) })
        .optional(),
      vehicleCapacityKg: z.preprocess(
        (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
        z.coerce
          .number({ error: t("validation.numberRequired") })
          .positive({ error: t("validation.capacityMustBePositive") })
          .max(100000, { error: t("validation.maxCharacters", { max: 100000 }) })
          .optional(),
      ),
      vehicleType: z
        .enum(COURIER_VEHICLE_TYPES, { error: t("validation.chooseVehicleType") })
        .optional(),
      vehicleMake: z
        .string()
        .trim()
        .max(80, { error: t("validation.maxCharacters", { max: 80 }) })
        .optional(),
      vehicleModel: z
        .string()
        .trim()
        .max(80, { error: t("validation.maxCharacters", { max: 80 }) })
        .optional(),
      vehiclePlateNumber: createOptionalPlateNumberField(t),
      vehicleCountryCode: createVehicleCountryCodeField(t),
    })
    .superRefine((value, context) => {
      if (value.accountType !== "COURIER") return;

      if (!value.phone) {
        context.addIssue({
          code: "custom",
          path: ["phone"],
          message: t("validation.phoneWithCountryCode"),
        });
      }

      if (!value.legalName || value.legalName.length < 2) {
        context.addIssue({
          code: "custom",
          path: ["legalName"],
          message: t("validation.minCharacters", { min: 2 }),
        });
      }

      if (!value.residentialAddress || value.residentialAddress.length < 5) {
        context.addIssue({
          code: "custom",
          path: ["residentialAddress"],
          message: t("validation.residentialAddressRequired"),
        });
      }

      if (!value.region || value.region.length < 2) {
        context.addIssue({
          code: "custom",
          path: ["region"],
          message: t("validation.regionRequired"),
        });
      }

      if (!value.district || value.district.length < 2) {
        context.addIssue({
          code: "custom",
          path: ["district"],
          message: t("validation.districtRequired"),
        });
      }

      if (!value.vehicleType) {
        context.addIssue({
          code: "custom",
          path: ["vehicleType"],
          message: t("validation.chooseVehicleType"),
        });
      }
    })
    .refine((value) => value.password === value.confirmPassword, {
      path: ["confirmPassword"],
      error: t("validation.passwordsDoNotMatch"),
    });

export const createForgotPasswordSchema = (t: Translator) =>
  z.object({
    email: createEmailField(t),
  });

export const createResetPasswordSchema = (t: Translator) =>
  z
    .object({
      token: createAccountTokenField(t),
      password: createPasswordField(t),
      confirmPassword: z.string().max(128),
    })
    .refine((value) => value.password === value.confirmPassword, {
      path: ["confirmPassword"],
      error: t("validation.passwordsDoNotMatch"),
    });

export const createVerifyEmailSchema = (t: Translator) =>
  z.object({
    token: createAccountTokenField(t),
  });

export const createSignInOtpSchema = (t: Translator) =>
  z.object({
    code: z
      .string()
      .trim()
      .regex(SIGN_IN_OTP_PATTERN, { error: t("validation.codeInvalid") }),
  });

/**
 * The role card on /sign-up feeds the provider button, and a visitor could post any
 * value they like. Only these three are accepted, and they are a routing hint: the
 * stored role stays CUSTOMER until an administrator approves an application.
 */
export const createSocialSignInSchema = (t: Translator) =>
  z.object({
    provider: z.enum(["google"]),
    role: z
      .enum(["BUYER", "SELLER", "COURIER"], { error: t("validation.chooseAccountType") })
      .optional(),
    next: z.string().max(512).optional(),
  });

/**
 * The settings form only ever touches the signed-in user's own row, so it carries no
 * identifiers: the phone is optional and stored in +E.164, and an empty field clears it.
 */
export const createAccountProfileSchema = (t: Translator) =>
  z.object({
    name: createNameField(t),
    phone: createOptionalPhoneNumberSchema(t),
  });

/**
 * Changing a password proves the old one first. The new value reuses the sign-up rules,
 * and a mismatch is reported on the confirmation field so the typed password survives.
 */
export const createChangePasswordSchema = (t: Translator) =>
  z
    .object({
      currentPassword: z
        .string()
        .min(1, { error: t("validation.passwordRequired") })
        .max(128, { error: t("validation.maxCharacters", { max: 128 }) }),
      password: createPasswordField(t),
      confirmPassword: z.string().max(128, { error: t("validation.maxCharacters", { max: 128 }) }),
    })
    .refine((value) => value.password === value.confirmPassword, {
      path: ["confirmPassword"],
      error: t("validation.passwordsDoNotMatch"),
    });

export const emailField = createEmailField(defaultTranslator);
export const passwordField = createPasswordField(defaultTranslator);
export const phoneNumberSchema = createPhoneNumberSchema(defaultTranslator);

export const nameField = createNameField(defaultTranslator);

export const signInSchema = createSignInSchema(defaultTranslator);
export const signUpSchema = createSignUpSchema(defaultTranslator);
export const forgotPasswordSchema = createForgotPasswordSchema(defaultTranslator);
export const resetPasswordSchema = createResetPasswordSchema(defaultTranslator);
export const verifyEmailSchema = createVerifyEmailSchema(defaultTranslator);
export const signInOtpSchema = createSignInOtpSchema(defaultTranslator);
export const socialSignInSchema = createSocialSignInSchema(defaultTranslator);
export const accountProfileSchema = createAccountProfileSchema(defaultTranslator);
export const changePasswordSchema = createChangePasswordSchema(defaultTranslator);

export const createVendorApplicationSchema = (t: Translator) =>
  z.object({
    name: createNameField(t),
    slug: z.preprocess(
      (value) => (typeof value === "string" ? value.trim().toLowerCase() : value),
      z
        .string()
        .min(3, { error: t("validation.minCharacters", { min: 3 }) })
        .max(64, { error: t("validation.maxCharacters", { max: 64 }) })
        .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
          error: t("validation.slugFormat"),
        }),
    ),
    description: z
      .string()
      .trim()
      .min(20, { error: t("validation.studioDescriptionMin", { min: 20 }) })
      .max(1000, { error: t("validation.maxCharacters", { max: 1000 }) }),
    contactPhone: createPhoneNumberSchema(t),
    departmentIds: z
      .array(z.uuid())
      .min(1, { error: t("validation.chooseDepartment") })
      .max(20),
  });

export const createVendorReviewSchema = (t: Translator) =>
  z
    .object({
      vendorId: z.uuid({ error: t("validation.applicationReferenceInvalid") }),
      decision: z.enum(["approve", "reject"]),
      note: z
        .string()
        .trim()
        .max(500, { error: t("validation.maxCharacters", { max: 500 }) })
        .default(""),
    })
    .superRefine((value, context) => {
      if (value.decision === "reject" && value.note.length < 3) {
        context.addIssue({
          code: "custom",
          path: ["note"],
          message: t("validation.explainDecisionToVendor"),
        });
      }
    });

export const createVendorAppealSchema = (t: Translator) =>
  z.object({
    reason: z
      .string()
      .trim()
      .min(20, {
        error: t("validation.appealReasonMin", { min: 20 }),
      })
      .max(1000, { error: t("validation.maxCharacters", { max: 1000 }) }),
  });

export const createVendorAppealReviewSchema = (t: Translator) =>
  z
    .object({
      vendorId: z.uuid(),
      decision: z.enum(["approve", "reject"]),
      note: z.string().trim().max(500).default(""),
    })
    .superRefine((value, context) => {
      if (value.decision === "reject" && value.note.length < 3) {
        context.addIssue({
          code: "custom",
          path: ["note"],
          message: t("validation.declineAppealReason"),
        });
      }
    });

export const vendorApplicationSchema = createVendorApplicationSchema(defaultTranslator);
export const vendorReviewSchema = createVendorReviewSchema(defaultTranslator);
export const vendorAppealSchema = createVendorAppealSchema(defaultTranslator);
export const vendorAppealReviewSchema = createVendorAppealReviewSchema(defaultTranslator);

export type SignInInput = z.infer<typeof signInSchema>;
export type SignUpInput = z.infer<typeof signUpSchema>;
export type VendorApplicationInput = z.infer<typeof vendorApplicationSchema>;
export type VendorReviewInput = z.infer<typeof vendorReviewSchema>;
