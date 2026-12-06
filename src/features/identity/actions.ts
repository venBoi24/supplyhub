"use server";

import { AuthError } from "next-auth";
import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";

import { Prisma } from "@/generated/prisma/client";
import { mergeGuestCartIntoUserCart } from "@/features/cart/service";
import {
  SIGNUP_COURIER_DOCUMENT_MAX_BYTES,
  SIGNUP_COURIER_DOCUMENTS_TOTAL_MAX_BYTES,
} from "@/features/delivery/document-rules";
import { logger } from "@/lib/logging/logger";
import { safeNextPath } from "@/lib/security/safe-redirect";
import { getPostSignInDestination } from "@/features/identity/sign-in-destination";
import { consumeAccountToken, issueAccountToken } from "@/server/auth/account-tokens";
import { signIn, signOut } from "@/server/auth/config";
import { hashPassword } from "@/server/auth/password";
import { getSessionActor } from "@/server/auth/session";
import { getDatabase } from "@/server/db/client";
import { createCourierAccount, parseCourierServiceAreas } from "@/server/delivery/couriers";
import {
  deletePreparedCourierDocument,
  prepareCourierDocument,
  storePreparedCourierDocument,
  type PreparedCourierDocument,
} from "@/server/delivery/documents";
import { notifyUser } from "@/server/delivery/notifications";
import { deliverAccountEmail } from "@/server/email/account-email";
import { AUTH_RATE_LIMITS } from "@/server/security/auth-rate-limits";
import { consumeRateLimits, getClientAddress } from "@/server/security/rate-limit";
import { getServerI18n } from "@/i18n/server";

import { firstFieldErrors, formValue, type FormState } from "./form-state";
import {
  createForgotPasswordSchema,
  createResetPasswordSchema,
  createSignInSchema,
  createSignUpSchema,
  createVerifyEmailSchema,
} from "./validation";

function isUniqueConstraintError(error: unknown): error is Prisma.PrismaClientKnownRequestError {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

const COURIER_SIGNUP_DOCUMENTS = [
  { field: "nationalId", type: "NATIONAL_ID", required: true },
  { field: "drivingLicence", type: "DRIVING_LICENCE", required: false },
  { field: "vehiclePhoto", type: "VEHICLE_PHOTO", required: false },
  { field: "vehicleRegistration", type: "VEHICLE_REGISTRATION", required: false },
] as const;

async function removePreparedCourierDocuments(
  documents: readonly PreparedCourierDocument[],
): Promise<void> {
  await Promise.all(documents.map((document) => deletePreparedCourierDocument(document)));
}

type PreparedCourierSignUpDocuments =
  | { ok: true; documents: PreparedCourierDocument[] }
  | { ok: false; fieldErrors: Record<string, string> };

async function prepareCourierSignUpDocuments(
  formData: FormData,
  ownerSegment: string,
  t: (key: string) => string,
): Promise<PreparedCourierSignUpDocuments> {
  const documents: PreparedCourierDocument[] = [];
  let totalBytes = 0;

  for (const spec of COURIER_SIGNUP_DOCUMENTS) {
    const entry = formData.get(spec.field);

    if (!(entry instanceof File) || entry.size === 0) {
      if (spec.required) {
        return {
          ok: false,
          fieldErrors: { [spec.field]: t("validation.fileRequired") },
        };
      }
      continue;
    }

    if (entry.size > SIGNUP_COURIER_DOCUMENT_MAX_BYTES) {
      return {
        ok: false,
        fieldErrors: { [spec.field]: t("delivery.errors.file_too_large") },
      };
    }

    totalBytes += entry.size;
    if (totalBytes > SIGNUP_COURIER_DOCUMENTS_TOTAL_MAX_BYTES) {
      return {
        ok: false,
        fieldErrors: { [spec.field]: t("validation.documentsTooLarge") },
      };
    }

    const bytes = new Uint8Array(await entry.arrayBuffer());
    const prepared = prepareCourierDocument({
      ownerSegment,
      type: spec.type,
      filename: entry.name,
      bytes,
      contentType: entry.type,
      maxBytes: SIGNUP_COURIER_DOCUMENT_MAX_BYTES,
    });

    if (!prepared.ok) {
      return {
        ok: false,
        fieldErrors: { [spec.field]: t(`delivery.errors.${prepared.error}`) },
      };
    }

    documents.push(prepared.document);
  }

  return { ok: true, documents };
}

export async function signInAction(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const { t } = await getServerI18n();
  const parsed = createSignInSchema(t).safeParse({
    email: formValue(formData, "email"),
    password: formValue(formData, "password"),
    next: formValue(formData, "next") || undefined,
  });

  if (!parsed.success) {
    return { status: "error", fieldErrors: firstFieldErrors(parsed.error) };
  }

  const address = await getClientAddress();
  const allowed = consumeRateLimits([
    { key: `sign-in:email:${parsed.data.email}`, rule: AUTH_RATE_LIMITS.signInByEmail },
    ...(address !== "unknown"
      ? [{ key: `sign-in:address:${address}`, rule: AUTH_RATE_LIMITS.signInByAddress }]
      : []),
  ]);

  if (!allowed) {
    return {
      status: "error",
      message: t("auth.errors.signInRateLimited"),
    };
  }

  try {
    await signIn("credentials", {
      email: parsed.data.email,
      password: parsed.data.password,
      redirect: false,
      redirectTo: safeNextPath(parsed.data.next, "/account"),
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return { status: "error", message: t("auth.errors.badCredentials") };
    }

    throw error;
  }

  const account = await getDatabase().user.findUnique({
    where: { email: parsed.data.email },
    select: { id: true, role: true, vendor: { select: { status: true } } },
  });

  if (account) {
    await mergeGuestCartIntoUserCart(account.id);
  }

  redirect(getPostSignInDestination(parsed.data.next, account?.role, account?.vendor?.status));
}

export async function signUpAction(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const { t } = await getServerI18n();
  const parsed = createSignUpSchema(t).safeParse({
    name: formValue(formData, "name"),
    email: formValue(formData, "email"),
    phone: formValue(formData, "phone") || undefined,
    accountType: formValue(formData, "accountType"),
    password: formValue(formData, "password"),
    confirmPassword: formValue(formData, "confirmPassword"),
    legalName: formValue(formData, "legalName") || undefined,
    dateOfBirth: formValue(formData, "dateOfBirth") || undefined,
    residentialAddress: formValue(formData, "residentialAddress") || undefined,
    region: formValue(formData, "region") || undefined,
    district: formValue(formData, "district") || undefined,
    drivingLicenceNumber: formValue(formData, "drivingLicenceNumber") || undefined,
    availabilityPreference: formValue(formData, "availabilityPreference") || undefined,
    serviceAreas: formValue(formData, "serviceAreas") || undefined,
    emergencyContactName: formValue(formData, "emergencyContactName") || undefined,
    emergencyContactPhone: formValue(formData, "emergencyContactPhone") || undefined,
    nationalIdNumber: formValue(formData, "nationalIdNumber") || undefined,
    licenceClass: formValue(formData, "licenceClass") || undefined,
    vehicleCapacityKg: formValue(formData, "vehicleCapacityKg") || undefined,
    experienceNote: formValue(formData, "experienceNote") || undefined,
    vehicleType: formValue(formData, "vehicleType") || undefined,
    vehicleMake: formValue(formData, "vehicleMake") || undefined,
    vehicleModel: formValue(formData, "vehicleModel") || undefined,
    vehiclePlateNumber: formValue(formData, "vehiclePlateNumber") || undefined,
    vehicleCountryCode: formValue(formData, "vehicleCountryCode"),
  });

  if (!parsed.success) {
    return { status: "error", fieldErrors: firstFieldErrors(parsed.error) };
  }

  const address = await getClientAddress();
  const allowed = consumeRateLimits([
    { key: `sign-up:email:${parsed.data.email}`, rule: AUTH_RATE_LIMITS.signUpByEmail },
    ...(address !== "unknown"
      ? [{ key: `sign-up:address:${address}`, rule: AUTH_RATE_LIMITS.signUpByAddress }]
      : []),
  ]);

  if (!allowed) {
    return {
      status: "error",
      message: t("auth.errors.signUpRateLimited"),
    };
  }

  const passwordHash = await hashPassword(parsed.data.password);

  if (parsed.data.accountType !== "COURIER") {
    let user: { id: string; email: string };

    try {
      user = await getDatabase().user.create({
        data: {
          name: parsed.data.name,
          email: parsed.data.email,
          phone: parsed.data.phone,
          passwordHash,
        },
        select: { id: true, email: true },
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        return {
          status: "error",
          message: t("auth.errors.signUpFailed"),
        };
      }

      throw error;
    }

    try {
      const token = await issueAccountToken(user.id, "EMAIL_VERIFICATION");
      await deliverAccountEmail({ purpose: "verification", to: user.email, token });
    } catch (error) {
      logger.error("identity.verification_email_failed", { error });
    }

    await mergeGuestCartIntoUserCart(user.id);

    try {
      await signIn("credentials", {
        email: parsed.data.email,
        password: parsed.data.password,
        redirect: false,
        redirectTo: parsed.data.accountType === "SELLER" ? "/vendor/apply" : "/account?welcome=1",
      });
    } catch (error) {
      if (!(error instanceof AuthError)) {
        throw error;
      }

      return {
        status: "success",
        message: t("auth.errors.accountCreated"),
      };
    }

    redirect(parsed.data.accountType === "SELLER" ? "/vendor/apply" : "/account?welcome=1");
  }

  // ---------------- independent courier account ----------------
  if (
    !parsed.data.phone ||
    !parsed.data.legalName ||
    !parsed.data.residentialAddress ||
    !parsed.data.region ||
    !parsed.data.district ||
    !parsed.data.vehicleType
  ) {
    // The schema refinement normally catches these; this keeps the handler safe
    // if the schema changes and TypeScript needs the narrowed values.
    return { status: "error", message: t("common.errors.invalidInput") };
  }

  const parsedAreas = parseCourierServiceAreas(parsed.data.serviceAreas);
  if (!parsedAreas.ok) {
    const areaErrorKey =
      parsedAreas.error === "too_many_areas"
        ? "validation.courierServiceAreasTooMany"
        : parsedAreas.error === "region_invalid"
          ? "validation.courierServiceAreaRegion"
          : "validation.courierServiceAreaDistrict";
    return { status: "error", fieldErrors: { serviceAreas: t(areaErrorKey) } };
  }

  const applicationId = randomUUID();
  const preparedDocuments = await prepareCourierSignUpDocuments(formData, applicationId, t);
  if (!preparedDocuments.ok) {
    return { status: "error", fieldErrors: preparedDocuments.fieldErrors };
  }

  const storedDocuments: PreparedCourierDocument[] = [];
  try {
    for (const document of preparedDocuments.documents) {
      await storePreparedCourierDocument(document);
      storedDocuments.push(document);
    }
  } catch (error) {
    await removePreparedCourierDocuments(storedDocuments);
    logger.error("identity.courier_document_upload_failed", { error });
    return { status: "error", message: t("auth.errors.courierDocumentUploadFailed") };
  }

  let account: { userId: string; applicationId: string };
  try {
    account = await createCourierAccount({
      userId: randomUUID(),
      applicationId,
      name: parsed.data.name,
      email: parsed.data.email,
      phone: parsed.data.phone,
      passwordHash,
      legalName: parsed.data.legalName,
      dateOfBirth: parsed.data.dateOfBirth ? new Date(parsed.data.dateOfBirth) : null,
      residentialAddress: parsed.data.residentialAddress ?? "",
      region: parsed.data.region ?? "",
      district: parsed.data.district ?? "",
      experienceNote: parsed.data.experienceNote ?? null,
      emergencyContactName: parsed.data.emergencyContactName ?? null,
      emergencyContactPhone: parsed.data.emergencyContactPhone ?? null,
      nationalIdNumber: parsed.data.nationalIdNumber ?? null,
      licenceNumber: parsed.data.drivingLicenceNumber ?? null,
      licenceClass: parsed.data.licenceClass ?? null,
      availabilityPreference: parsed.data.availabilityPreference ?? null,
      serviceAreas: parsedAreas.areas,
      vehicle: {
        type: parsed.data.vehicleType,
        make: parsed.data.vehicleMake ?? null,
        model: parsed.data.vehicleModel ?? null,
        plateNumber: parsed.data.vehiclePlateNumber ?? null,
        capacityKg: parsed.data.vehicleCapacityKg ?? null,
        countryCode: parsed.data.vehicleCountryCode,
      },
      documents: storedDocuments,
    });
  } catch (error) {
    await removePreparedCourierDocuments(storedDocuments);

    if (isUniqueConstraintError(error)) {
      return { status: "error", message: t("auth.errors.courierSignUpFailed") };
    }

    logger.error("identity.courier_sign_up_failed", { error });
    throw error;
  }

  try {
    const token = await issueAccountToken(account.userId, "EMAIL_VERIFICATION");
    await deliverAccountEmail({ purpose: "verification", to: parsed.data.email, token });
  } catch (error) {
    logger.error("identity.verification_email_failed", { error });
  }

  await notifyUser({
    userId: account.userId,
    type: "courier_application_submitted",
    titleKey: "delivery.notifications.courierApplicationSubmitted.title",
    bodyKey: "delivery.notifications.courierApplicationSubmitted.body",
    dedupeKey: `courier-application:${account.applicationId}:submitted`,
    data: { applicationId: account.applicationId },
  });

  await mergeGuestCartIntoUserCart(account.userId);

  try {
    await signIn("credentials", {
      email: parsed.data.email,
      password: parsed.data.password,
      redirect: false,
      redirectTo: "/courier",
    });
  } catch (error) {
    if (!(error instanceof AuthError)) {
      throw error;
    }

    return {
      status: "success",
      message: t("auth.errors.courierAccountCreated"),
    };
  }

  redirect("/courier");
}

export async function signOutAction(): Promise<void> {
  await signOut({ redirectTo: "/" });
}

export async function signOutEverywhereAction(): Promise<void> {
  const actor = await getSessionActor();

  if (!actor) {
    redirect("/sign-in");
  }

  await getDatabase().user.update({
    where: { id: actor.id },
    data: { sessionVersion: { increment: 1 } },
  });

  await signOut({ redirectTo: "/sign-in?signout=all" });
}

export async function forgotPasswordAction(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const { t } = await getServerI18n();
  const parsed = createForgotPasswordSchema(t).safeParse({
    email: formValue(formData, "email"),
  });

  if (!parsed.success) {
    return { status: "error", fieldErrors: firstFieldErrors(parsed.error) };
  }

  const address = await getClientAddress();
  const allowed = consumeRateLimits([
    { key: `recovery:email:${parsed.data.email}`, rule: AUTH_RATE_LIMITS.recoveryByEmail },
    ...(address !== "unknown"
      ? [{ key: `recovery:address:${address}`, rule: AUTH_RATE_LIMITS.recoveryByAddress }]
      : []),
  ]);

  if (!allowed) {
    return {
      status: "error",
      message: t("auth.errors.resetRateLimited"),
    };
  }

  const user = await getDatabase().user.findUnique({
    where: { email: parsed.data.email },
    select: { id: true, email: true, status: true },
  });

  if (user?.status === "ACTIVE") {
    try {
      const token = await issueAccountToken(user.id, "PASSWORD_RESET");
      await deliverAccountEmail({ purpose: "password-reset", to: user.email, token });
    } catch (error) {
      logger.error("identity.password_reset_email_failed", { error });
    }
  }

  return {
    status: "success",
    message: t("auth.errors.resetSent"),
  };
}

export async function resetPasswordAction(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const { t } = await getServerI18n();
  const parsed = createResetPasswordSchema(t).safeParse({
    token: formValue(formData, "token"),
    password: formValue(formData, "password"),
    confirmPassword: formValue(formData, "confirmPassword"),
  });

  if (!parsed.success) {
    return { status: "error", fieldErrors: firstFieldErrors(parsed.error) };
  }

  const address = await getClientAddress();

  if (
    !consumeRateLimits([{ key: `reset:address:${address}`, rule: AUTH_RATE_LIMITS.resetByAddress }])
  ) {
    return {
      status: "error",
      message: t("auth.errors.resetAttemptRateLimited"),
    };
  }

  const consumed = await consumeAccountToken(parsed.data.token, "PASSWORD_RESET");

  if (!consumed) {
    return {
      status: "error",
      message: t("auth.errors.resetLinkInvalid"),
    };
  }

  const passwordHash = await hashPassword(parsed.data.password);

  await getDatabase().user.update({
    where: { id: consumed.userId },
    data: {
      passwordHash,
      sessionVersion: { increment: 1 },
    },
  });

  redirect("/sign-in?reset=1");
}

export async function verifyEmailAction(formData: FormData): Promise<void> {
  const { t } = await getServerI18n();
  const parsed = createVerifyEmailSchema(t).safeParse({
    token: formValue(formData, "token"),
  });

  if (!parsed.success) {
    redirect("/verify-email?status=invalid");
  }

  const address = await getClientAddress();

  if (
    !consumeRateLimits([
      { key: `verify:address:${address}`, rule: AUTH_RATE_LIMITS.verificationByAddress },
    ])
  ) {
    redirect("/verify-email?status=slow-down");
  }

  const consumed = await consumeAccountToken(parsed.data.token, "EMAIL_VERIFICATION");

  if (!consumed) {
    redirect("/verify-email?status=invalid");
  }

  await getDatabase().user.update({
    where: { id: consumed.userId },
    data: { emailVerifiedAt: new Date() },
  });

  const actor = await getSessionActor();

  redirect(actor?.id === consumed.userId ? "/account?verified=1" : "/sign-in?verified=1");
}

export async function resendVerificationAction(): Promise<void> {
  const actor = await getSessionActor();

  if (!actor) {
    redirect("/sign-in?next=/account");
  }

  if (
    !consumeRateLimits([{ key: `verify:resend:${actor.id}`, rule: AUTH_RATE_LIMITS.resendByUser }])
  ) {
    redirect("/account?verification=slow-down");
  }

  const user = await getDatabase().user.findUnique({
    where: { id: actor.id },
    select: { id: true, email: true, emailVerifiedAt: true, status: true },
  });

  if (user && !user.emailVerifiedAt && user.status === "ACTIVE") {
    try {
      const token = await issueAccountToken(user.id, "EMAIL_VERIFICATION");
      await deliverAccountEmail({ purpose: "verification", to: user.email, token });
    } catch (error) {
      logger.error("identity.verification_email_failed", { error });
    }
  }

  redirect("/account?verification=sent");
}
