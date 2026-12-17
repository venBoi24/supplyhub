"use server";

import { AuthError } from "next-auth";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

import { Prisma } from "@/generated/prisma/client";
import { mergeGuestCartIntoUserCart } from "@/features/cart/service";
import { courierApplicationLifecycle } from "@/features/delivery/courier-status";
import { logger } from "@/lib/logging/logger";
import { safeNextPath } from "@/lib/security/safe-redirect";
import {
  getPostSignInDestination,
  getSocialSignInDestination,
} from "@/features/identity/sign-in-destination";
import {
  isAffirming,
  legalAcceptanceView,
  legalAcceptanceViewForFlow,
} from "@/features/legal/acceptance-view";
import { LEGAL_ACCEPTANCE_FIELD } from "@/features/legal/ticks";
import { consumeAccountToken, issueAccountToken } from "@/server/auth/account-tokens";
import { signIn, signOut } from "@/server/auth/config";
import { completeSocialLink } from "@/server/auth/oauth-accounts";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import { isSocialProviderEnabled } from "@/server/auth/providers";
import { findPendingOtpContext, issueSignInOtp, verifySignInOtp } from "@/server/auth/sign-in-otp";
import { writeSignUpIntentCookie } from "@/server/auth/sign-up-intent";
import { getPendingSignIn, getSessionActor } from "@/server/auth/session";
import { getDatabase } from "@/server/db/client";
import { loadCourierSignInFacts } from "@/server/delivery/courier-sign-in";
import { recordRegistrationAcceptance } from "@/server/legal/acceptance";
import { createSellerAccount } from "@/server/vendors/registration";
import { deliverAccountEmail } from "@/server/email/account-email";
import { AUTH_RATE_LIMITS } from "@/server/security/auth-rate-limits";
import { consumeRateLimits, getClientAddress } from "@/server/security/rate-limit";
import { getServerI18n } from "@/i18n/server";

import { firstFieldErrors, formValue, type FormState } from "./form-state";
import {
  createAccountProfileSchema,
  createChangePasswordSchema,
  createForgotPasswordSchema,
  createResetPasswordSchema,
  createSignInOtpSchema,
  createSignInSchema,
  createSignUpSchema,
  createSocialSignInSchema,
  createVerifyEmailSchema,
} from "./validation";

function isUniqueConstraintError(error: unknown): error is Prisma.PrismaClientKnownRequestError {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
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
    select: {
      id: true,
      role: true,
      vendor: { select: { status: true } },
      courierProfile: {
        select: {
          id: true,
          status: true,
          applications: {
            take: 1,
            orderBy: { createdAt: "desc" },
            select: { status: true },
          },
        },
      },
    },
  });

  if (account) {
    await mergeGuestCartIntoUserCart(account.id);
  }

  const courierLifecycle = account?.courierProfile
    ? courierApplicationLifecycle(
        account.courierProfile.status,
        account.courierProfile.applications[0]?.status,
      )
    : null;

  redirect(
    getPostSignInDestination(
      parsed.data.next,
      account?.role,
      account?.vendor?.status,
      Boolean(account?.courierProfile),
      courierLifecycle,
    ),
  );
}

export async function signUpAction(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const { t, locale } = await getServerI18n();
  const parsed = createSignUpSchema(t).safeParse({
    name: formValue(formData, "name"),
    email: formValue(formData, "email"),
    phone: formValue(formData, "phone") || undefined,
    accountType: formValue(formData, "accountType"),
    password: formValue(formData, "password"),
    confirmPassword: formValue(formData, "confirmPassword"),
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

  const wantsToSell = parsed.data.accountType === "SELLER";
  // The tick is the only acceptance value read from the form. Whether it counts as agreement is decided
  // against the documents the server computed for this flow, and versions, fingerprints and the moment of
  // agreement are all decided on the server below.
  const acceptance = await legalAcceptanceViewForFlow(
    wantsToSell ? "SELLER_SIGN_UP" : "BUYER_SIGN_UP",
  );
  const affirmed = isAffirming(acceptance, formData);

  if (acceptance.controls.length > 0 && !affirmed) {
    // There is no account to half-create: the documents this flow offers were not all agreed to, so
    // nothing is written and the form says which box is still empty.
    return {
      status: "error",
      message: t("legal.acceptMissingTick"),
      fieldErrors: { [LEGAL_ACCEPTANCE_FIELD]: t("legal.acceptMissingTick") },
    };
  }
  const acceptedAt = new Date();
  let user: { id: string; email: string };

  try {
    if (wantsToSell) {
      const account = await createSellerAccount({
        name: parsed.data.name,
        email: parsed.data.email,
        phone: parsed.data.phone ?? null,
        passwordHash,
        affirmed,
        locale,
        acceptedAt,
      });

      user = { id: account.userId, email: parsed.data.email };
    } else {
      // The buyer's agreement is written inside the transaction that creates the account, so the buyer
      // row and the acceptance that authorised it either both exist or neither does.
      user = await getDatabase().$transaction(async (transaction) => {
        const created = await transaction.user.create({
          data: {
            name: parsed.data.name,
            email: parsed.data.email,
            phone: parsed.data.phone,
            passwordHash,
          },
          select: { id: true, email: true },
        });

        await recordRegistrationAcceptance(transaction, {
          subjectReference: created.id,
          flow: "BUYER_SIGN_UP",
          locale,
          acceptedAt,
          affirmed,
        });

        return created;
      });
    }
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

  if (!wantsToSell) {
    // A buyer has nothing left to fill in, so the password stays theirs to type: sign-up hands
    // them to /sign-in, where getPostSignInDestination routes each role onward.
    redirect("/sign-in?created=1");
  }

  // A seller has two more steps in front of them, so the session they just earned is kept and
  // the flow continues at /vendor/onboarding, which reads the application row written above and
  // stops on the unfinished step. Registration and every later sign-in resolve through the same
  // persisted state, so neither one can land an applicant on the buyer account page.
  try {
    await signIn("credentials", {
      email: parsed.data.email,
      password: parsed.data.password,
      redirect: false,
      redirectTo: "/vendor/onboarding",
    });
  } catch (error) {
    if (error instanceof AuthError) {
      logger.error("identity.seller_auto_sign_in_failed", { error });
      redirect("/sign-in?created=1");
    }

    throw error;
  }

  redirect("/vendor/onboarding");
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
    redirect("/sign-in?next=/account/settings");
  }

  if (
    !consumeRateLimits([{ key: `verify:resend:${actor.id}`, rule: AUTH_RATE_LIMITS.resendByUser }])
  ) {
    redirect("/account/settings?verification=slow-down");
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

  // The notice lands on the page that owns the control, so the buyer sees the result
  // of the click they just made instead of a dashboard they did not ask for.
  redirect("/account/settings?verification=sent");
}

/**
 * Where a code-verifying visitor came from.
 *
 * The pending session owns the destination for the ordinary case, but a guard can bounce straight
 * here — a phone that scanned a one-time verification link while its Google sign-in was still
 * waiting for a code, for instance. Carrying the path through the URL keeps that code spendable
 * after the visitor types the six digits instead of leaving them signed in on the studio overview.
 */
function verifySignInHref(next: string | undefined): string {
  return `/verify-sign-in?next=${encodeURIComponent(safeNextPath(next, "/account"))}`;
}

/** A destination the page was rendered with, accepted only when the redirect guard returns it whole. */
function formNextPath(value: string | undefined): string | null {
  if (!value) return null;
  return safeNextPath(value, "") === value ? value : null;
}

/**
 * Sends the visitor to Google with their chosen account type attached. The choice is
 * stored in a signed cookie rather than in the OAuth state or the return URL because
 * Auth.js owns both of those, and an editable role would be a privilege hint an attacker
 * controls. Nothing about the account is trusted until the emailed code comes back.
 */
export async function startSocialSignInAction(input: {
  provider: string;
  role?: string;
  next?: string;
}): Promise<void> {
  const { t } = await getServerI18n();
  const parsed = createSocialSignInSchema(t).safeParse(input);

  if (!parsed.success || !isSocialProviderEnabled(parsed.data.provider)) {
    redirect("/sign-in?error=social-unavailable");
  }

  // Someone who already has a usable session, or a code waiting for them, should not
  // start a second provider round trip.
  const actor = await getSessionActor();
  if (actor) {
    const courier = await loadCourierSignInFacts(actor.id);
    redirect(
      getPostSignInDestination(
        parsed.data.next,
        actor.role,
        actor.vendor?.status,
        courier.hasProfile,
        courier.lifecycle,
      ),
    );
  }

  if (await getPendingSignIn()) {
    redirect(verifySignInHref(parsed.data.next));
  }

  const address = await getClientAddress();
  if (
    address !== "unknown" &&
    !consumeRateLimits([
      { key: `social:start:${address}`, rule: AUTH_RATE_LIMITS.socialStartByAddress },
    ])
  ) {
    redirect("/sign-in?error=social-rate-limited");
  }

  await writeSignUpIntentCookie({ role: parsed.data.role, next: parsed.data.next });

  try {
    await signIn(parsed.data.provider, { redirectTo: "/verify-sign-in" });
  } catch (error) {
    if (error instanceof AuthError) {
      logger.warn("auth.social.start_failed", { provider: parsed.data.provider });
      redirect("/sign-in?error=social-failed");
    }

    throw error;
  }

  redirect("/sign-in?error=social-failed");
}

/**
 * Completes a social sign-in. The session is only upgraded because this row flipped to
 * verified, which the Auth.js jwt callback re-reads on the next request, so there is no
 * second token to mint and nothing to replay.
 */
export async function verifySignInOtpAction(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const { t } = await getServerI18n();
  const parsed = createSignInOtpSchema(t).safeParse({ code: formValue(formData, "code") });

  if (!parsed.success) {
    return { status: "error", fieldErrors: firstFieldErrors(parsed.error) };
  }

  const pending = await getPendingSignIn();

  if (!pending) {
    // No pending session means nothing to attach the code to: start the sign-in again.
    redirect("/sign-in?error=social-expired");
  }

  const address = await getClientAddress();
  if (
    !consumeRateLimits([
      { key: `otp:verify:email:${pending.email}`, rule: AUTH_RATE_LIMITS.otpVerifyByEmail },
      ...(address !== "unknown"
        ? [{ key: `otp:verify:address:${address}`, rule: AUTH_RATE_LIMITS.otpVerifyByAddress }]
        : []),
    ])
  ) {
    return { status: "error", message: t("auth.errors.codeRateLimited") };
  }

  const result = await verifySignInOtp({ userId: pending.userId, code: parsed.data.code });

  if (!result.ok) {
    if (result.error === "mismatch") {
      return { status: "error", fieldErrors: { code: t("auth.errors.codeIncorrect") } };
    }

    if (result.error === "too_many_attempts") {
      return { status: "error", message: t("auth.errors.codeTooManyAttempts") };
    }

    return { status: "error", message: t("auth.errors.codeExpired") };
  }

  // Only now is the provider identity attached to the account it matched by email.
  await completeSocialLink({
    userId: pending.userId,
    provider: result.otp.provider,
    providerAccountId: result.otp.providerAccountId,
    email: result.otp.email,
  });

  const user = await getDatabase().user.findUnique({
    where: { id: pending.userId },
    select: {
      id: true,
      role: true,
      vendor: { select: { status: true } },
      courierProfile: {
        select: {
          id: true,
          status: true,
          applications: {
            take: 1,
            orderBy: { createdAt: "desc" },
            select: { status: true },
          },
        },
      },
    },
  });

  await mergeGuestCartIntoUserCart(pending.userId);

  const courierLifecycle = user?.courierProfile
    ? courierApplicationLifecycle(
        user.courierProfile.status,
        user.courierProfile.applications[0]?.status,
      )
    : null;

  // The intent stored before the provider round trip wins: it is what the visitor chose. The form's own
  // value exists only for a session that arrived here from a guard, which had no chance to write one.
  const nextPath = result.otp.nextPath ?? formNextPath(formValue(formData, "next"));
  const destination = getSocialSignInDestination({
    intentRole: result.otp.intentRole,
    nextPath,
    role: user?.role,
    vendorStatus: user?.vendor?.status,
    hasVendor: Boolean(user?.vendor),
    hasCourierProfile: Boolean(user?.courierProfile),
    courierLifecycle,
  });

  // A social account is created inside the callback with no form in front of it, so this first
  // authenticated request is where its agreement is collected — on the account panel, not from a
  // callback, which keeps a legal record out of the authentication failure modes (§10 row 6). A page the
  // visitor was aiming at still wins, and while nothing in the pack is published nothing is outstanding,
  // so this branch does not fire yet.
  if (!nextPath && user && (await legalAcceptanceView(user)).controls.length > 0) {
    redirect("/account/settings#legal");
  }

  redirect(destination);
}

export async function resendSignInOtpAction(): Promise<void> {
  const pending = await getPendingSignIn();

  if (!pending) {
    redirect("/sign-in?error=social-expired");
  }

  const address = await getClientAddress();
  if (
    address !== "unknown" &&
    !consumeRateLimits([
      { key: `otp:send:address:${address}`, rule: AUTH_RATE_LIMITS.otpSendByAddress },
    ])
  ) {
    redirect("/verify-sign-in?error=slow-down");
  }

  const context = await findPendingOtpContext(pending.userId);
  let provider = context?.provider ?? pending.provider;
  let providerAccountId = context?.providerAccountId ?? null;
  let email = context?.email ?? null;

  // A resend with no row left means the code expired and was pruned, so the provider
  // identity has to come back from the link itself. If even that is gone the visitor is
  // sent to the start again rather than emailed a code for an unknown account.
  if (!providerAccountId || !email) {
    const account = await getDatabase().oAuthAccount.findFirst({
      where: { userId: pending.userId },
      orderBy: { createdAt: "desc" },
      select: { provider: true, providerAccountId: true, email: true },
    });
    const user = await getDatabase().user.findUnique({
      where: { id: pending.userId },
      select: { id: true, email: true },
    });

    provider = account?.provider ?? provider;
    providerAccountId = account?.providerAccountId ?? null;
    email = account?.email ?? user?.email ?? pending.email;
  }

  if (!providerAccountId) {
    redirect("/sign-in?error=social-expired");
  }

  const issued = await issueSignInOtp({
    userId: pending.userId,
    provider,
    providerAccountId,
    email,
    intentRole: context?.intentRole ?? null,
    nextPath: context?.nextPath ?? null,
  });

  if (!issued.ok) {
    logger.warn("auth.sign_in_otp.resend_refused", {
      userId: pending.userId,
      reason: issued.error,
    });
    redirect(
      `/verify-sign-in?error=${issued.error === "rate_limited" ? "slow-down" : "send-failed"}`,
    );
  }

  redirect("/verify-sign-in?sent=1");
}

/**
 * Abandoning a social sign-in has to clear the cookie, not just navigate away: the
 * pending token would otherwise keep bouncing the visitor back to /verify-sign-in.
 */
export async function cancelSignInOtpAction(): Promise<void> {
  const pending = await getPendingSignIn();

  if (!pending) {
    redirect("/sign-in");
  }

  await signOut({ redirectTo: "/sign-in" });
}

/**
 * Settings writes the signed-in account's own name and phone. The id comes from the
 * session, never the form, and the phone is normalised to +E.164 by the schema so a
 * blank field is stored as NULL rather than an empty string.
 */
export async function updateAccountProfileAction(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const { t } = await getServerI18n();
  const actor = await getSessionActor();

  if (!actor) {
    return { status: "error", message: t("account.settings.signInAgain") };
  }

  const parsed = createAccountProfileSchema(t).safeParse({
    name: formValue(formData, "name"),
    phone: formValue(formData, "phone"),
  });

  if (!parsed.success) {
    return { status: "error", fieldErrors: firstFieldErrors(parsed.error) };
  }

  if (
    !consumeRateLimits([{ key: `profile:${actor.id}`, rule: AUTH_RATE_LIMITS.profileUpdateByUser }])
  ) {
    return { status: "error", message: t("account.settings.profileRateLimited") };
  }

  await getDatabase().user.update({
    where: { id: actor.id },
    data: { name: parsed.data.name, phone: parsed.data.phone ?? null },
  });

  revalidatePath("/account");
  revalidatePath("/account/settings");
  logger.info("identity.profile_updated", { userId: actor.id });

  return { status: "success", message: t("account.settings.profileSaved") };
}

/**
 * A password change proves the current one before writing the new hash, then bumps
 * `sessionVersion`, which invalidates every issued token including this browser's.
 * Signing out afterwards is therefore not decoration: the old cookie is worthless and
 * the visitor must start again with the new password. Nothing about the password itself
 * is ever logged.
 */
export async function changePasswordAction(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const { t } = await getServerI18n();
  const actor = await getSessionActor();

  if (!actor) {
    return { status: "error", message: t("account.settings.signInAgain") };
  }

  const parsed = createChangePasswordSchema(t).safeParse({
    currentPassword: formValue(formData, "currentPassword"),
    password: formValue(formData, "password"),
    confirmPassword: formValue(formData, "confirmPassword"),
  });

  if (!parsed.success) {
    return { status: "error", fieldErrors: firstFieldErrors(parsed.error) };
  }

  if (
    !consumeRateLimits([
      { key: `password:${actor.id}`, rule: AUTH_RATE_LIMITS.passwordChangeByUser },
    ])
  ) {
    return { status: "error", message: t("account.settings.passwordRateLimited") };
  }

  const account = await getDatabase().user.findUnique({
    where: { id: actor.id },
    select: { passwordHash: true, status: true },
  });

  if (!account || account.status !== "ACTIVE") {
    return { status: "error", message: t("account.settings.signInAgain") };
  }

  // A social-only account has no secret to check. Its first password comes from the
  // reset link, which is the same path a forgotten password takes.
  if (!account.passwordHash) {
    return { status: "error", message: t("account.settings.passwordUseReset") };
  }

  const matches = await verifyPassword(account.passwordHash, parsed.data.currentPassword);

  if (!matches) {
    logger.warn("identity.password_change_denied", { userId: actor.id });

    return {
      status: "error",
      fieldErrors: { currentPassword: t("account.settings.passwordIncorrect") },
    };
  }

  await getDatabase().user.update({
    where: { id: actor.id },
    data: {
      passwordHash: await hashPassword(parsed.data.password),
      sessionVersion: { increment: 1 },
    },
  });

  logger.info("identity.password_changed", { userId: actor.id });

  // `signOut` throws the redirect, so this return value never reaches the client. It is
  // here because the action's state type has to stay `FormState` for `useActionState`.
  await signOut({ redirectTo: "/sign-in?password=changed" });

  return { status: "success", message: t("account.settings.passwordChangedNotice") };
}
