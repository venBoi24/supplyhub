"use client";

import { useActionState, useRef } from "react";

import { CourierStepActions } from "@/components/delivery/courier-step-actions";
import { PasswordInput } from "@/components/forms/password-input";
import { Field } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { Input } from "@/components/ui/input";
import {
  courierAccountStepAction,
  courierProfileStartAction,
} from "@/features/delivery/courier-onboarding-actions";
import { COURIER_ACCOUNT_STEP_LIMITS } from "@/features/delivery/courier-onboarding";
import { initialFormState } from "@/features/identity/form-state";
import { useT } from "@/i18n/client";

/**
 * Page one of courier registration, in two shapes.
 *
 * A visitor with no account types credentials here; the action creates the user, the courier
 * profile and a DRAFT application together, signs the session in, and sends them to page two. A
 * signed-in customer who is only now applying to deliver already has credentials, so the same page
 * shows the identity fields alone.
 *
 * The password rules are mirrored from `createPasswordField` on purpose. The old single-page wizard
 * only asked HTML5 whether a field was filled, so a 9-character password travelled through four more
 * steps and four document uploads before the server rejected it and threw the applicant back to the
 * start. Here, Continue cannot be pressed until the password is one the server will accept.
 */
export function CourierAccountStepForm({ defaults }: { defaults?: AccountDefaults }) {
  const t = useT();
  const [state, action] = useActionState(courierAccountStepAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  const errors = state.fieldErrors;
  // A refused answer comes back with the rest of what was typed still in place. Credentials are the
  // exception: they never travel back out of the server.
  const kept = state.values;

  function checkPasswordMatch() {
    const form = formRef.current;
    if (!form) return;

    const password = form.querySelector<HTMLInputElement>("#courier-password");
    const confirm = form.querySelector<HTMLInputElement>("#courier-confirm-password");
    if (!password || !confirm) return;

    const mismatched = confirm.value.length > 0 && confirm.value !== password.value;
    confirm.setCustomValidity(mismatched ? t("validation.passwordsDoNotMatch") : "");
  }

  return (
    <form ref={formRef} action={action} className="space-y-5">
      <FormMessage state={state} />

      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          id="courier-name"
          name="name"
          label={t("auth.name")}
          defaultValue={kept?.name ?? defaults?.name}
          required
          minLength={COURIER_ACCOUNT_STEP_LIMITS.name.min}
          maxLength={COURIER_ACCOUNT_STEP_LIMITS.name.max}
          autoComplete="name"
          error={errors?.name}
        />
        <TextField
          id="courier-legal-name"
          name="legalName"
          label={t("auth.legalName")}
          defaultValue={kept?.legalName ?? defaults?.legalName}
          required
          minLength={COURIER_ACCOUNT_STEP_LIMITS.legalName.min}
          maxLength={COURIER_ACCOUNT_STEP_LIMITS.legalName.max}
          autoComplete="name"
          error={errors?.legalName}
        />
        <TextField
          id="courier-email"
          name="email"
          label={t("auth.email")}
          type="email"
          defaultValue={kept?.email}
          required
          maxLength={254}
          autoComplete="email"
          error={errors?.email}
        />
        <TextField
          id="courier-phone"
          name="phone"
          label={t("auth.phone")}
          type="tel"
          defaultValue={kept?.phone ?? defaults?.phone}
          required
          minLength={COURIER_ACCOUNT_STEP_LIMITS.phone.min}
          maxLength={COURIER_ACCOUNT_STEP_LIMITS.phone.max}
          autoComplete="tel"
          hint={t("auth.phoneHint")}
          error={errors?.phone}
        />
        <TextField
          id="courier-region"
          name="region"
          label={t("auth.serviceRegion")}
          defaultValue={kept?.region ?? defaults?.region}
          required
          minLength={COURIER_ACCOUNT_STEP_LIMITS.region.min}
          maxLength={COURIER_ACCOUNT_STEP_LIMITS.region.max}
          error={errors?.region}
        />
        <TextField
          id="courier-district"
          name="district"
          label={t("auth.serviceDistrict")}
          defaultValue={kept?.district ?? defaults?.district}
          required
          minLength={COURIER_ACCOUNT_STEP_LIMITS.district.min}
          maxLength={COURIER_ACCOUNT_STEP_LIMITS.district.max}
          error={errors?.district}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("auth.password")} htmlFor="courier-password" error={errors?.password}>
          <PasswordInput
            id="courier-password"
            name="password"
            required
            minLength={COURIER_ACCOUNT_STEP_LIMITS.password.min}
            maxLength={COURIER_ACCOUNT_STEP_LIMITS.password.max}
            autoComplete="new-password"
            onInput={checkPasswordMatch}
            aria-invalid={errors?.password ? true : undefined}
            aria-describedby={errors?.password ? "courier-password-error" : undefined}
          />
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            {t("validation.minCharacters", { min: COURIER_ACCOUNT_STEP_LIMITS.password.min })}
          </p>
        </Field>
        <Field
          label={t("auth.confirmPassword")}
          htmlFor="courier-confirm-password"
          error={errors?.confirmPassword}
        >
          <PasswordInput
            id="courier-confirm-password"
            name="confirmPassword"
            required
            maxLength={COURIER_ACCOUNT_STEP_LIMITS.password.max}
            autoComplete="new-password"
            onInput={checkPasswordMatch}
            aria-invalid={errors?.confirmPassword ? true : undefined}
            aria-describedby={
              errors?.confirmPassword ? "courier-confirm-password-error" : undefined
            }
          />
        </Field>
      </div>

      <CourierStepActions backHref={null} />
    </form>
  );
}

/** The same page for someone who already signed in: no credentials, only the courier basics. */
export function CourierProfileStartForm({
  defaults,
}: {
  defaults: { name: string; phone: string | null };
}) {
  const t = useT();
  const [state, action] = useActionState(courierProfileStartAction, initialFormState);
  const errors = state.fieldErrors;
  const kept = state.values;

  return (
    <form action={action} className="space-y-5">
      <FormMessage state={state} />

      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          id="courier-legal-name"
          name="legalName"
          label={t("auth.legalName")}
          defaultValue={kept?.legalName ?? defaults.name}
          required
          minLength={COURIER_ACCOUNT_STEP_LIMITS.legalName.min}
          maxLength={COURIER_ACCOUNT_STEP_LIMITS.legalName.max}
          autoComplete="name"
          error={errors?.legalName}
        />
        <TextField
          id="courier-phone"
          name="phone"
          label={t("auth.phone")}
          type="tel"
          defaultValue={kept?.phone ?? defaults.phone ?? ""}
          required
          minLength={COURIER_ACCOUNT_STEP_LIMITS.phone.min}
          maxLength={COURIER_ACCOUNT_STEP_LIMITS.phone.max}
          autoComplete="tel"
          hint={t("auth.phoneHint")}
          error={errors?.phone}
        />
        <TextField
          id="courier-region"
          name="region"
          label={t("auth.serviceRegion")}
          defaultValue={kept?.region}
          required
          minLength={COURIER_ACCOUNT_STEP_LIMITS.region.min}
          maxLength={COURIER_ACCOUNT_STEP_LIMITS.region.max}
          error={errors?.region}
        />
        <TextField
          id="courier-district"
          name="district"
          label={t("auth.serviceDistrict")}
          defaultValue={kept?.district}
          required
          minLength={COURIER_ACCOUNT_STEP_LIMITS.district.min}
          maxLength={COURIER_ACCOUNT_STEP_LIMITS.district.max}
          error={errors?.district}
        />
      </div>

      <CourierStepActions backHref="/account" />
    </form>
  );
}

interface AccountDefaults {
  name?: string;
  legalName?: string;
  phone?: string;
  region?: string;
  district?: string;
}

function TextField({
  id,
  name,
  label,
  error,
  hint,
  ...props
}: React.ComponentProps<"input"> & {
  id: string;
  name: string;
  label: string;
  error?: string;
  hint?: string;
}) {
  return (
    <Field label={label} htmlFor={id} hint={hint} error={error}>
      <Input
        id={id}
        name={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        {...props}
      />
    </Field>
  );
}
