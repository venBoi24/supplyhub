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

/**
 * A password has to clear this length before the form lets it through. Both copies of the rule —
 * the zod field below and the client-side gate in `PasswordInput` — read these numbers so a signup,
 * a reset link and the settings page cannot drift apart.
 */
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

export const createPasswordField = (t: Translator) =>
  z
    .string()
    .min(PASSWORD_MIN_LENGTH, {
      error: t("validation.minCharacters", { min: PASSWORD_MIN_LENGTH }),
    })
    .max(PASSWORD_MAX_LENGTH, {
      error: t("validation.maxCharacters", { max: PASSWORD_MAX_LENGTH }),
    });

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

export const createNameField = (t: Translator) =>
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

export const createOptionalIsoDateField = (t: Translator) =>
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

export const createOptionalPlateNumberField = (t: Translator) =>
  z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z
      .string()
      .trim()
      .max(24, { error: t("validation.maxCharacters", { max: 24 }) })
      .transform((value) => value.toUpperCase())
      .optional(),
  );

/** The plate a courier registers with is mandatory, so an empty field stops the step here. */
export const createPlateNumberField = (t: Translator) =>
  z
    .string({ error: t("validation.plateRequired") })
    .trim()
    .min(2, { error: t("validation.plateRequired") })
    .max(24, { error: t("validation.maxCharacters", { max: 24 }) })
    .transform((value) => value.toUpperCase());

export const createVehicleCountryCodeField = (t: Translator) =>
  z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? "TZ" : value),
    z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{2}$/, { error: t("validation.countryCodeFormat") })
      .default("TZ"),
  );

export const createSignUpSchema = (t: Translator) =>
  z
    .object({
      name: createNameField(t),
      email: createEmailField(t),
      phone: createOptionalPhoneNumberSchema(t),
      accountType: z.enum(["BUYER", "SELLER"], {
        error: t("validation.chooseAccountType"),
      }),
      password: createPasswordField(t),
      confirmPassword: z.string().max(128),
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
