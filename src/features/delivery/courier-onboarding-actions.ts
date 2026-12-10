"use server";

import { AuthError } from "next-auth";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

import { logger } from "@/lib/logging/logger";
import { getServerI18n } from "@/i18n/server";
import {
  COURIER_ONBOARDING_STEPS,
  courierOnboardingHref,
  isCourierStepComplete,
  type CourierOnboardingStep,
} from "@/features/delivery/courier-onboarding";
import {
  createCourierAccountStepSchema,
  createCourierIdentityStepSchema,
  createCourierPersonalStepSchema,
  createCourierProfileStartStepSchema,
  createCourierServiceStepSchema,
  createCourierVehicleStepSchema,
} from "@/features/delivery/courier-onboarding-validation";
import { firstFieldErrors, formValue, type FormState } from "@/features/identity/form-state";
import { hashPassword } from "@/server/auth/password";
import { signIn } from "@/server/auth/config";
import { getDatabase } from "@/server/db/client";
import { requireActor, requireCourierOnboardingAccess } from "@/server/auth/guards";
import {
  courierStateOf,
  isCourierUniqueError,
  loadCourierOnboardingRow,
} from "@/server/delivery/courier-onboarding-row";
import {
  createCourierProfile,
  parseCourierServiceAreas,
  submitCourierApplication,
} from "@/server/delivery/couriers";
import { uploadDocument } from "@/server/delivery/documents";
import { notifyUser } from "@/server/delivery/notifications";
import { issueAccountToken } from "@/server/auth/account-tokens";
import { deliverAccountEmail } from "@/server/email/account-email";
import { AUTH_RATE_LIMITS } from "@/server/security/auth-rate-limits";
import { consumeRateLimits, getClientAddress } from "@/server/security/rate-limit";
import { SIGNUP_COURIER_DOCUMENT_MAX_BYTES } from "@/features/delivery/document-rules";
import type { DeliveryDocumentType } from "@/generated/prisma/enums";

/**
 * Courier registration, one page per step.
 *
 * Every action follows the shape the seller onboarding actions established: validate only this
 * step, re-check the step gate against the persisted row, write inside a transaction, then
 * `redirect()` to the next page. Navigation is a server redirect rather than a client router call,
 * so a refresh or a browser-back lands on the same page with the same saved answers — which is what
 * the old single-page wizard could not do.
 */

const nextHref = (step: CourierOnboardingStep, saved = true) => {
  const index = COURIER_ONBOARDING_STEPS.findIndex((entry) => entry.id === step);
  const next = COURIER_ONBOARDING_STEPS[index + 1];
  const href = next ? courierOnboardingHref(next.id) : "/courier/register/review";
  return saved ? `${href}?saved=1` : href;
};

type StepUpload =
  | { kind: "empty" }
  | { kind: "too_large" }
  | { kind: "ready"; bytes: Uint8Array; filename: string; contentType: string };

/**
 * Read one file field. "No file chosen" and "that file is too big" are different answers and have
 * to stay different, or an applicant with an oversized scan is told to attach something.
 */
async function readUpload(formData: FormData, field: string): Promise<StepUpload> {
  const entry = formData.get(field);
  if (!(entry instanceof File) || entry.size === 0) return { kind: "empty" };
  if (entry.size > SIGNUP_COURIER_DOCUMENT_MAX_BYTES) return { kind: "too_large" };

  return {
    kind: "ready",
    bytes: new Uint8Array(await entry.arrayBuffer()),
    filename: entry.name,
    contentType: entry.type,
  };
}

function emptyUploadMessage(kind: "empty" | "too_large", t: (key: string) => string): string {
  return kind === "too_large" ? t("delivery.errors.file_too_large") : t("validation.fileRequired");
}

/**
 * The answers a rejected step hands back to its form.
 *
 * An action response is serialised into the page, so anything listed here is readable by whoever
 * holds the device: credentials are named out of it rather than left in and cleared later. Files are
 * absent because a browser will not let a page restore a chosen file.
 */
function echoable(
  input: Record<string, string | undefined>,
  drop: readonly string[] = ["password", "confirmPassword"],
) {
  return Object.fromEntries(
    Object.entries(input)
      .filter(([key]) => !drop.includes(key))
      .map(([key, value]) => [key, value ?? ""]),
  );
}

/**
 * `uploadDocument` already rejected the bytes on content type, extension, size and magic numbers.
 * Each reason has copy; an unmapped one falls back to the generic upload failure rather than
 * rendering a raw key.
 */
function documentErrorMessage(reason: string | undefined, t: (key: string) => string): string {
  const known = [
    "invalid_content_type",
    "invalid_file_extension",
    "file_too_large",
    "empty_file",
    "invalid_file_signature",
  ];

  return known.includes(reason ?? "")
    ? t(`delivery.errors.${reason}`)
    : t("auth.errors.courierDocumentUploadFailed");
}

export async function courierAccountStepAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { t } = await getServerI18n();
  const input = {
    name: formValue(formData, "name"),
    email: formValue(formData, "email"),
    phone: formValue(formData, "phone"),
    legalName: formValue(formData, "legalName"),
    region: formValue(formData, "region"),
    district: formValue(formData, "district"),
    password: formValue(formData, "password"),
    confirmPassword: formValue(formData, "confirmPassword"),
  };
  const parsed = createCourierAccountStepSchema(t).safeParse(input);

  if (!parsed.success) {
    return {
      status: "error",
      fieldErrors: firstFieldErrors(parsed.error),
      values: echoable(input),
    };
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
      values: echoable(input),
    };
  }

  const database = getDatabase();
  // The address is never named back: `signUpAction` reports a clash the same generic way, and a
  // registration form that says "this email exists" is an account-discovery service.
  const existing = await database.user.findUnique({
    where: { email: parsed.data.email },
    select: { id: true },
  });

  if (existing) {
    return { status: "error", message: t("auth.errors.signUpFailed"), values: echoable(input) };
  }

  // The password is hashed before anything is written and only the digest reaches the database.
  const passwordHash = await hashPassword(parsed.data.password);

  try {
    await database.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: parsed.data.name,
          email: parsed.data.email,
          phone: parsed.data.phone,
          passwordHash,
          role: "CUSTOMER",
        },
        select: { id: true },
      });

      const profile = await tx.courierProfile.create({
        data: {
          userId: user.id,
          legalName: parsed.data.legalName,
          phone: parsed.data.phone,
          region: parsed.data.region,
          district: parsed.data.district,
          vendorId: null,
          status: "PENDING",
          availability: "OFFLINE",
        },
        select: { id: true },
      });

      await tx.courierApplication.create({
        data: { courierId: profile.id, status: "DRAFT", resubmissionCount: 0 },
      });
    });
  } catch (error) {
    if (isCourierUniqueError(error)) {
      return { status: "error", message: t("auth.errors.signUpFailed"), values: echoable(input) };
    }

    logger.error("courier.onboarding.account_failed", { error });
    return {
      status: "error",
      message: t("auth.errors.courierSignUpFailed"),
      values: echoable(input),
    };
  }

  const email = parsed.data.email;
  try {
    const userId = await database.user.findUniqueOrThrow({
      where: { email },
      select: { id: true },
    });
    const token = await issueAccountToken(userId.id, "EMAIL_VERIFICATION");
    await deliverAccountEmail({ purpose: "verification", to: email, token });
  } catch (error) {
    logger.error("identity.verification_email_failed", { error });
  }

  // The rest of the registration is a set of pages, so the applicant needs the session now. The
  // account stays a CUSTOMER until the application is actually submitted; being a courier is earned
  // by finishing, exactly as the single-page flow handed back a pending application.
  try {
    await signIn("credentials", {
      email,
      password: parsed.data.password,
      redirect: false,
      redirectTo: nextHref("account"),
    });
  } catch (error) {
    if (error instanceof AuthError) {
      logger.error("courier.onboarding.auto_sign_in_failed", { error });
      redirect("/sign-in?created=1");
    }

    throw error;
  }

  revalidatePath("/courier/register");
  redirect(nextHref("account"));
}

/**
 * The account page for someone who already has a SupplyHub login.
 *
 * No credentials change here: an existing customer is only opening the courier file that the rest of
 * the pages fill in. The profile and its DRAFT application are created together, so a step page can
 * never find a profile without something to attach its documents to.
 */
export async function courierProfileStartAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { t } = await getServerI18n();
  const actor = await requireActor("/courier/register/account");

  if (actor.role !== "CUSTOMER") {
    return { status: "error", message: t("auth.errors.courierSignUpFailed") };
  }

  const input = {
    legalName: formValue(formData, "legalName"),
    phone: formValue(formData, "phone"),
    region: formValue(formData, "region"),
    district: formValue(formData, "district"),
  };
  const parsed = createCourierProfileStartStepSchema(t).safeParse(input);

  if (!parsed.success) {
    return {
      status: "error",
      fieldErrors: firstFieldErrors(parsed.error),
      values: echoable(input, []),
    };
  }

  const created = await createCourierProfile({
    userId: actor.id,
    legalName: parsed.data.legalName,
    phone: parsed.data.phone,
    region: parsed.data.region,
    district: parsed.data.district,
  });

  if (!created.ok) {
    // A profile already exists, which means another tab finished this step. Carry on rather than
    // reporting a failure for work that is actually done.
    if (created.error === "already_exists") {
      redirect(nextHref("account"));
    }

    logger.warn("courier.onboarding.profile_start_rejected", { error: created.error });
    return {
      status: "error",
      message: t("auth.errors.courierSignUpFailed"),
      values: echoable(input, []),
    };
  }

  revalidatePath("/courier/register");
  redirect(nextHref("account"));
}

export async function courierPersonalStepAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { t } = await getServerI18n();
  const { actor } = await requireCourierOnboardingAccess("personal");
  const input = {
    residentialAddress: formValue(formData, "residentialAddress"),
    dateOfBirth: formValue(formData, "dateOfBirth"),
    emergencyContactName: formValue(formData, "emergencyContactName"),
    emergencyContactPhone: formValue(formData, "emergencyContactPhone"),
  };
  const parsed = createCourierPersonalStepSchema(t).safeParse({
    ...input,
    dateOfBirth: input.dateOfBirth || undefined,
  });

  if (!parsed.success) {
    return {
      status: "error",
      fieldErrors: firstFieldErrors(parsed.error),
      values: echoable(input, []),
    };
  }

  await getDatabase().courierProfile.update({
    where: { userId: actor.id },
    data: {
      residentialAddress: parsed.data.residentialAddress,
      dateOfBirth: parsed.data.dateOfBirth
        ? new Date(`${parsed.data.dateOfBirth}T00:00:00.000Z`)
        : null,
      emergencyContactName: parsed.data.emergencyContactName ?? null,
      emergencyContactPhone: parsed.data.emergencyContactPhone ?? null,
    },
  });

  revalidatePath("/courier/register");
  redirect(nextHref("personal"));
}

export async function courierIdentityStepAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { t } = await getServerI18n();
  const { actor, row } = await requireCourierOnboardingAccess("identity");

  if (!row?.applicationId) {
    return { status: "error", message: t("delivery.courierOnboarding.errors.noApplication") };
  }

  const input = {
    nationalIdNumber: formValue(formData, "nationalIdNumber"),
    drivingLicenceNumber: formValue(formData, "drivingLicenceNumber"),
    licenceClass: formValue(formData, "licenceClass"),
  };
  const parsed = createCourierIdentityStepSchema(t).safeParse(input);

  if (!parsed.success) {
    return {
      status: "error",
      fieldErrors: firstFieldErrors(parsed.error),
      values: echoable(input, []),
    };
  }

  const nationalIdUpload = await readUpload(formData, "nationalId");
  if (nationalIdUpload.kind !== "ready") {
    return {
      status: "error",
      fieldErrors: { nationalId: emptyUploadMessage(nationalIdUpload.kind, t) },
      values: echoable(input, []),
    };
  }

  const drivingLicenceUpload = await readUpload(formData, "drivingLicence");
  if (drivingLicenceUpload.kind === "too_large") {
    return {
      status: "error",
      fieldErrors: { drivingLicence: emptyUploadMessage("too_large", t) },
      values: echoable(input, []),
    };
  }

  const documents: Array<{
    type: DeliveryDocumentType;
    bytes: Uint8Array;
    filename: string;
    contentType: string;
  }> = [
    { type: "NATIONAL_ID", ...nationalIdUpload },
    ...(drivingLicenceUpload.kind === "ready"
      ? [{ type: "DRIVING_LICENCE" as const, ...drivingLicenceUpload }]
      : []),
  ];

  for (const document of documents) {
    const result = await uploadDocument({
      ownerId: { courierApplicationId: row.applicationId },
      capturedById: actor.id,
      type: document.type,
      filename: document.filename,
      bytes: document.bytes,
      contentType: document.contentType,
    });

    if (!result.ok) {
      return {
        status: "error",
        fieldErrors: {
          [document.type === "NATIONAL_ID" ? "nationalId" : "drivingLicence"]: documentErrorMessage(
            result.error,
            t,
          ),
        },
        values: echoable(input, []),
      };
    }
  }

  await getDatabase().courierProfile.update({
    where: { userId: actor.id },
    data: {
      nationalIdNumber: parsed.data.nationalIdNumber ?? null,
      licenceNumber: parsed.data.drivingLicenceNumber ?? null,
      licenceClass: parsed.data.licenceClass ?? null,
    },
  });

  revalidatePath("/courier/register");
  redirect(nextHref("identity"));
}

export async function courierVehicleStepAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { t } = await getServerI18n();
  const { actor, row } = await requireCourierOnboardingAccess("vehicle");

  const input = {
    vehicleType: formValue(formData, "vehicleType"),
    vehicleMake: formValue(formData, "vehicleMake"),
    vehicleModel: formValue(formData, "vehicleModel"),
    vehiclePlateNumber: formValue(formData, "vehiclePlateNumber"),
    vehicleCountryCode: formValue(formData, "vehicleCountryCode"),
    vehicleCapacityKg: formValue(formData, "vehicleCapacityKg"),
  };
  const parsed = createCourierVehicleStepSchema(t).safeParse(input);

  if (!parsed.success) {
    return {
      status: "error",
      fieldErrors: firstFieldErrors(parsed.error),
      values: echoable(input, []),
    };
  }

  const database = getDatabase();
  const profile = await database.courierProfile.findUnique({
    where: { userId: actor.id },
    select: { id: true },
  });

  if (!profile) {
    return { status: "error", message: t("delivery.courierOnboarding.errors.noApplication") };
  }

  // A courier registers the vehicle they deliver with, so re-saving this step replaces the live
  // row instead of stacking a second one against the unique (countryCode, plateNumber) index.
  const existingVehicle = await database.deliveryVehicle.findFirst({
    where: { courierId: profile.id, active: true },
    select: { id: true },
  });

  const vehicleData = {
    type: parsed.data.vehicleType,
    make: parsed.data.vehicleMake ?? null,
    model: parsed.data.vehicleModel ?? null,
    plateNumber: parsed.data.vehiclePlateNumber ?? null,
    capacityKg: parsed.data.vehicleCapacityKg ?? null,
    countryCode: parsed.data.vehicleCountryCode,
  };

  try {
    if (existingVehicle) {
      await database.deliveryVehicle.update({
        where: { id: existingVehicle.id },
        data: vehicleData,
      });
    } else {
      await database.deliveryVehicle.create({
        data: { ...vehicleData, courierId: profile.id, active: true },
      });
    }
  } catch (error) {
    if (isCourierUniqueError(error)) {
      return {
        status: "error",
        fieldErrors: { vehiclePlateNumber: t("delivery.courierOnboarding.errors.plateTaken") },
        values: echoable(input, []),
      };
    }

    logger.error("courier.onboarding.vehicle_failed", { error });
    return {
      status: "error",
      message: t("auth.errors.courierSignUpFailed"),
      values: echoable(input, []),
    };
  }

  const optionalDocuments: Array<[string, DeliveryDocumentType]> = [
    ["vehiclePhoto", "VEHICLE_PHOTO"],
    ["vehicleRegistration", "VEHICLE_REGISTRATION"],
  ];

  if (row?.applicationId) {
    for (const [field, type] of optionalDocuments) {
      const upload = await readUpload(formData, field);
      if (upload.kind === "empty") continue;
      if (upload.kind === "too_large") {
        return {
          status: "error",
          fieldErrors: { [field]: emptyUploadMessage("too_large", t) },
          values: echoable(input, []),
        };
      }

      const result = await uploadDocument({
        ownerId: { courierApplicationId: row.applicationId },
        capturedById: actor.id,
        type,
        filename: upload.filename,
        bytes: upload.bytes,
        contentType: upload.contentType,
      });

      if (!result.ok) {
        // The vehicle row is already saved, so say which file failed instead of failing the step.
        return {
          status: "error",
          fieldErrors: { [field]: documentErrorMessage(result.error, t) },
          values: echoable(input, []),
        };
      }
    }
  }

  revalidatePath("/courier/register");
  redirect(nextHref("vehicle"));
}

export async function courierServiceStepAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { t } = await getServerI18n();
  const { actor } = await requireCourierOnboardingAccess("service");
  const input = {
    region: formValue(formData, "region"),
    district: formValue(formData, "district"),
    availabilityPreference: formValue(formData, "availabilityPreference"),
    serviceAreas: formValue(formData, "serviceAreas"),
    experienceNote: formValue(formData, "experienceNote"),
  };
  const parsed = createCourierServiceStepSchema(t).safeParse(input);

  if (!parsed.success) {
    return {
      status: "error",
      fieldErrors: firstFieldErrors(parsed.error),
      values: echoable(input, []),
    };
  }

  const areas = parsedCourierAreas(parsed.data.serviceAreas, t);
  if (!areas.ok) {
    return { ...areas.state, values: echoable(input, []) };
  }

  const database = getDatabase();
  const profile = await database.courierProfile.findUnique({
    where: { userId: actor.id },
    select: { id: true },
  });

  if (!profile) {
    return { status: "error", message: t("delivery.courierOnboarding.errors.noApplication") };
  }

  // The home region always counts as coverage, so this step can never leave a courier with an
  // empty service list and an unsatisfiable completion rule.
  const rows = dedupeAreas([
    { region: parsed.data.region, district: parsed.data.district },
    ...areas.areas,
  ]);

  await database.$transaction(async (tx) => {
    await tx.courierProfile.update({
      where: { userId: actor.id },
      data: {
        region: parsed.data.region,
        district: parsed.data.district,
        availabilityPreference: parsed.data.availabilityPreference ?? null,
        experienceNote: parsed.data.experienceNote ?? null,
      },
    });

    await tx.courierServiceArea.deleteMany({ where: { courierId: profile.id } });
    await tx.courierServiceArea.createMany({
      data: rows.map((row) => ({
        courierId: profile.id,
        region: row.region,
        district: row.district ?? null,
      })),
    });
  });

  revalidatePath("/courier/register");
  redirect("/courier/register/review?saved=1");
}

/** The last page submits the whole application: it checks every step, then hands it to review. */
export async function courierReviewStepAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { t } = await getServerI18n();
  const { actor } = await requireCourierOnboardingAccess("service");

  if (formValue(formData, "consent") !== "true") {
    return {
      status: "error",
      message: t("delivery.courierOnboarding.errors.consentRequired"),
      values: { consent: "" },
    };
  }

  const row = await loadCourierOnboardingRow(actor.id);
  const state = courierStateOf(row);
  const firstIncomplete = COURIER_ONBOARDING_STEPS.find(
    (entry) => !isCourierStepComplete(entry.id, state),
  );

  if (!row?.applicationId || !row.courierId) {
    return { status: "error", message: t("delivery.courierOnboarding.errors.noApplication") };
  }

  if (firstIncomplete) {
    // Saying which step is missing beats a silent bounce: the applicant can see the gap.
    return {
      status: "error",
      message: t("delivery.courierOnboarding.errors.stepIncomplete", {
        step: t(firstIncomplete.labelKey),
      }),
      fieldErrors: {
        [firstIncomplete.id]: t("delivery.courierOnboarding.errors.stepIncompleteShort"),
      },
      // The tick was honest; only the missing step was the problem.
      values: { consent: "true" },
    };
  }

  if (row.applicationStatus !== "DRAFT") {
    // Already handed in. Treat a repeat submit as settled rather than creating a second application.
    redirect("/courier/register/review");
  }

  const submitted = await submitCourierApplication(row.courierId);
  if (!submitted.ok) {
    logger.warn("courier.onboarding.submit_rejected", { error: submitted.error });
    return {
      status: "error",
      message: t("auth.errors.courierSignUpFailed"),
      values: { consent: "true" },
    };
  }

  await getDatabase().user.update({
    where: { id: actor.id },
    data: { role: "COURIER" },
  });

  try {
    await notifyUser({
      userId: actor.id,
      type: "courier_application_submitted",
      titleKey: "delivery.notifications.courierApplicationSubmitted.title",
      bodyKey: "delivery.notifications.courierApplicationSubmitted.body",
      dedupeKey: `courier-application:${row.applicationId}:submitted`,
      data: { applicationId: row.applicationId },
    });
  } catch (error) {
    logger.error("courier.onboarding.submit_notification_failed", { error });
  }

  revalidatePath("/courier");
  revalidatePath("/admin/couriers");
  redirect("/courier/register/review?submitted=1");
}

function dedupeAreas(
  input: ReadonlyArray<{ region: string; district?: string | null }>,
): Array<{ region: string; district?: string | null }> {
  const seen = new Set<string>();
  const output: Array<{ region: string; district?: string | null }> = [];

  for (const area of input) {
    const district = area.district?.trim() || null;
    const key = `${area.region.trim().toLowerCase()}|${(district ?? "").toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    output.push({ region: area.region.trim(), district });
  }

  return output;
}

function parsedCourierAreas(value: string | undefined, t: (key: string) => string) {
  const result = parseCourierServiceAreas(value);
  if (result.ok) return { ok: true as const, areas: result.areas };

  const errorKey =
    result.error === "too_many_areas"
      ? "validation.courierServiceAreasTooMany"
      : result.error === "region_invalid"
        ? "validation.courierServiceAreaRegion"
        : "validation.courierServiceAreaDistrict";

  return {
    ok: false as const,
    state: { status: "error", fieldErrors: { serviceAreas: t(errorKey) } } satisfies FormState,
  };
}
