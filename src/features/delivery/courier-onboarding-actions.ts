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
  requiredDocumentSlotStates,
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
import { courierAcceptanceView, isAffirming } from "@/features/legal/acceptance-view";
import { LEGAL_ACCEPTANCE_FIELD } from "@/features/legal/ticks";
import { recordAcceptanceDecline } from "@/server/legal/acceptance";
import { hashPassword } from "@/server/auth/password";
import { signIn } from "@/server/auth/config";
import { getDatabase } from "@/server/db/client";
import {
  requireActor,
  requireCourierOnboardingAccess,
  requireCourierReviewAccess,
} from "@/server/auth/guards";
import {
  courierStateOf,
  isCourierUniqueError,
  loadCourierOnboardingRow,
} from "@/server/delivery/courier-onboarding-row";
import { auditDelivery } from "@/server/delivery/audit";
import {
  createCourierProfile,
  parseCourierServiceAreas,
  submitCourierApplication,
} from "@/server/delivery/couriers";
import { notifyUser } from "@/server/delivery/notifications";
import { issueAccountToken } from "@/server/auth/account-tokens";
import { deliverAccountEmail } from "@/server/email/account-email";
import { AUTH_RATE_LIMITS } from "@/server/security/auth-rate-limits";
import { consumeRateLimits, getClientAddress } from "@/server/security/rate-limit";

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
          registrationSource: "INDEPENDENT",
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

/**
 * Section B's text answers on the consolidated verification page: the National ID number and the
 * licence pair. The captures themselves (card, selfie, licence document) arrive through the private
 * verification upload endpoints, which is what lets one phone camera serve every slot.
 */
export async function courierLicenceDetailsAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { t } = await getServerI18n();
  const { actor } = await requireCourierOnboardingAccess("verification");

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

  await getDatabase().courierProfile.update({
    where: { userId: actor.id },
    data: {
      nationalIdNumber: parsed.data.nationalIdNumber ?? null,
      licenceNumber: parsed.data.drivingLicenceNumber ?? null,
      licenceClass: parsed.data.licenceClass ?? null,
    },
  });

  revalidatePath("/courier/register");
  redirect("/courier/register/verification?saved=1");
}

/**
 * Sections C and D's answers: the vehicle row and its declared ownership. `SELF` never stores an
 * owner name, and the conditional owner-name demand is enforced here server-side, not left to the
 * form. The vehicle captures arrive through the same private upload endpoints as every other slot.
 */
export async function courierVehicleStepAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { t } = await getServerI18n();
  const { actor } = await requireCourierOnboardingAccess("verification");

  const input = {
    vehicleType: formValue(formData, "vehicleType"),
    vehicleMake: formValue(formData, "vehicleMake"),
    vehicleModel: formValue(formData, "vehicleModel"),
    vehiclePlateNumber: formValue(formData, "vehiclePlateNumber"),
    vehicleCountryCode: formValue(formData, "vehicleCountryCode"),
    vehicleCapacityKg: formValue(formData, "vehicleCapacityKg"),
    vehicleOwnerType: formValue(formData, "vehicleOwnerType"),
    vehicleOwnerName: formValue(formData, "vehicleOwnerName"),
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

  // A courier registers the vehicle they deliver with, so re-saving replaces the live row instead
  // of stacking a second one against the unique (countryCode, plateNumber) index.
  const existingVehicle = await database.deliveryVehicle.findFirst({
    where: { courierId: profile.id, active: true },
    select: { id: true },
  });

  const borrowed =
    parsed.data.vehicleOwnerType === "OTHER_PERSON" ||
    parsed.data.vehicleOwnerType === "OTHER_COMPANY";

  const vehicleData = {
    type: parsed.data.vehicleType,
    make: parsed.data.vehicleMake,
    model: parsed.data.vehicleModel,
    plateNumber: parsed.data.vehiclePlateNumber,
    capacityKg: parsed.data.vehicleCapacityKg ?? null,
    countryCode: parsed.data.vehicleCountryCode,
    ownerType: parsed.data.vehicleOwnerType,
    ownerName: borrowed ? (parsed.data.vehicleOwnerName ?? null) : null,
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

  revalidatePath("/courier/register");
  redirect("/courier/register/verification?saved=1");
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
  const { t, locale } = await getServerI18n();
  // The review page is deliberately readable while a step is incomplete, so this action must not
  // sit behind the step gate: that guard redirects to the missing step, which turned "Confirm and
  // submit" into a silent bounce. Completeness is still enforced below, from the persisted row.
  const { actor, row } = await requireCourierReviewAccess();

  if (!row?.applicationId || !row.courierId) {
    return { status: "error", message: t("delivery.courierOnboarding.errors.noApplication") };
  }

  const state = courierStateOf(row);
  const firstIncomplete = COURIER_ONBOARDING_STEPS.find(
    (entry) => !isCourierStepComplete(entry.id, state),
  );

  if (firstIncomplete) {
    // Saying which step is missing beats a silent bounce: the applicant can see the gap.
    return {
      status: "error",
      message: t("delivery.courierOnboarding.errors.stepIncomplete", {
        step: t(firstIncomplete.labelKey),
      }),
      fieldErrors: {
        [firstIncomplete.href]: t("delivery.courierOnboarding.errors.stepIncompleteShort"),
      },
      // The tick was honest; only the missing step was the problem.
      values: { consent: formValue(formData, "consent") === "true" ? "true" : "" },
    };
  }

  // A refused required capture still occupies its slot, so step completeness alone would let a
  // rejected document through. The reviewer could never approve it, so the hand-in is refused here.
  if (Array.isArray(row.documents)) {
    const slots = requiredDocumentSlotStates({
      documents: row.documents,
      vehicleType: row.vehicle?.type ?? null,
      ownerType: row.vehicle?.ownerType ?? null,
      registrationSource: row.registrationSource,
      selfieSkipped: Boolean(row.verificationSkippedAt),
    });
    if (slots.some((slot) => !slot.satisfied)) {
      const verificationStep = COURIER_ONBOARDING_STEPS.find(
        (entry) => entry.id === "verification",
      )!;
      return {
        status: "error",
        message: t("delivery.courierOnboarding.errors.documentsRejected"),
        fieldErrors: {
          [verificationStep.href]: t("delivery.courierOnboarding.errors.documentsRejectedShort"),
        },
        values: { consent: formValue(formData, "consent") === "true" ? "true" : "" },
      };
    }
  }

  if (formValue(formData, "consent") !== "true") {
    return {
      status: "error",
      message: t("delivery.courierOnboarding.errors.consentRequired"),
      values: { consent: "" },
    };
  }

  if (row.applicationStatus !== "DRAFT") {
    // Already handed in. Treat a repeat submit as settled rather than creating a second application.
    redirect("/courier/register/review");
  }

  // Becoming a delivery partner is a capacity of its own, so the acceptance belongs to the moment the
  // application is handed in rather than the account step that opened the draft. Which of the two
  // delivery documents binds the applicant is decided from their own profile, not from this form.
  const acceptance = await courierAcceptanceView(actor.id);
  const affirmed = isAffirming(acceptance, formData);

  if (acceptance.controls.length > 0 && !affirmed) {
    // The applicant has an account, so the refusal is recorded against it; handing in the application
    // without the capacity's documents agreed to stays impossible.
    await recordAcceptanceDecline({
      subjectReference: actor.id,
      documentCodes: acceptance.controls.map((control) => control.code),
      source: "COURIER_APPLICATION",
    });

    return {
      status: "error",
      message: t("legal.acceptMissingTick"),
      fieldErrors: { [LEGAL_ACCEPTANCE_FIELD]: t("legal.acceptMissingTick") },
      values: { consent: "true" },
    };
  }

  const submitted = await submitCourierApplication(row.courierId, {
    actorId: actor.id,
    locale,
    affirmed,
  });
  if (!submitted.ok) {
    if (submitted.error === "already_submitted") {
      // A second tab or an old page: the application is already in, so show the submitted view.
      redirect("/courier/register/review?submitted=1");
    }
    logger.warn("courier.onboarding.submit_rejected", { error: submitted.error });
    return {
      status: "error",
      message: t("auth.errors.courierSignUpFailed"),
      values: { consent: "true" },
    };
  }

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
  revalidatePath("/admin/delivery");
  redirect("/courier/register/review?submitted=1");
}

/**
 * "Skip the live selfie for now" on the verification step. Nothing is removed: the slot stays
 * on the page, and this only records that the applicant deferred it, so the review page can
 * hand the application in and the administrator sees the gap on the approval card. It waives
 * the selfie slot alone — every other capture keeps gating. Seller-managed drivers never get
 * this path, because their owning seller decides on exactly the NIDA and the live selfie.
 */
export async function skipCourierVerificationAction(
  _previous: FormState,
  _formData: FormData,
): Promise<FormState> {
  const { t } = await getServerI18n();
  const { actor } = await requireCourierOnboardingAccess("verification");
  const row = await loadCourierOnboardingRow(actor.id);

  if (!row?.courierId || !row.applicationId) {
    return { status: "error", message: t("delivery.courierOnboarding.errors.noApplication") };
  }

  if (row.applicationStatus !== "DRAFT") {
    redirect("/courier/register/review");
  }

  if (row.registrationSource === "SELLER_MANAGED") {
    return { status: "error", message: t("delivery.courierOnboarding.errors.skipUnavailable") };
  }

  // The capture already landed; there is nothing left to defer.
  if (row.documentTypes.includes("SELFIE")) {
    redirect("/courier/register/verification");
  }

  await getDatabase().$transaction(async (tx) => {
    await tx.courierProfile.update({
      where: { id: row.courierId },
      data: { verificationSkippedAt: new Date() },
    });
    await auditDelivery(tx, {
      actorId: actor.id,
      action: "USER_UPDATED",
      targetType: "courier",
      targetId: row.courierId,
      metadata: { event: "courier_verification_skipped", applicationId: row.applicationId },
    });
  });

  logger.info("courier.verification.skipped", { courierId: row.courierId });
  revalidatePath("/courier/register");
  revalidatePath("/admin/delivery");
  redirect("/courier/register/verification?skipped=1");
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
