"use client";

import { ChevronLeft } from "lucide-react";
import { useRef, useState, useActionState } from "react";

import {
  SocialSignInButtons,
  type SocialProviderEntry,
} from "@/components/auth/social-sign-in-buttons";
import { PasswordInput } from "@/components/forms/password-input";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { Input } from "@/components/ui/input";
import { signUpAction } from "@/features/identity/actions";
import { initialFormState } from "@/features/identity/form-state";
import { LegalAcceptanceChecks } from "@/features/legal/legal-acceptance-form";
import type { LegalAcceptanceControl } from "@/features/legal/ticks";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@/features/identity/validation";
import { useT } from "@/i18n/client";

/** Credentials never travel back out of the server, so they are the fields a retry leaves empty. */
const SECRETS = new Set(["password", "confirmPassword"]);

/**
 * Page one of seller registration: the account, on its own URL, in the same frame as the rest of the
 * application.
 *
 * The fields, their names, and the action that consumes them are the ones the shared sign-up wizard
 * already used for a seller — this page changes where they live, not what is asked or what is sent.
 * `accountType` stays in the payload as a hidden value because the server routes a seller through
 * `createSellerAccount` on that field alone.
 *
 * Continue cannot be pressed on a password the server would refuse. The old wizard only asked HTML5
 * whether a field was filled, so a nine-character password travelled through a review step and came
 * back as an error on a field that had already been left.
 */
export function SellerAccountStepForm({
  socialProviders = [],
  acceptance = [],
}: {
  /** Computed on the server: empty when the Google credentials are not configured. */
  socialProviders?: readonly SocialProviderEntry[];
  /** Computed on the server for the seller capacity: empty while no document in the pack is published. */
  acceptance?: readonly LegalAcceptanceControl[];
}) {
  const t = useT();
  const [state, action] = useActionState(signUpAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const errors = state.fieldErrors;

  function checkPasswordMatch() {
    const form = formRef.current;
    if (!form) return;

    const password = form.querySelector<HTMLInputElement>("#seller-password");
    const confirm = form.querySelector<HTMLInputElement>("#seller-confirm-password");
    if (!password || !confirm) return;

    const mismatched = confirm.value.length > 0 && confirm.value !== password.value;
    confirm.setCustomValidity(mismatched ? t("validation.passwordsDoNotMatch") : "");
  }

  /** A refused answer comes back with everything else the applicant typed still in place. */
  function submitAccountStep(formData: FormData) {
    const kept: Record<string, string> = {};
    for (const [key, value] of formData.entries()) {
      if (typeof value === "string" && !SECRETS.has(key)) kept[key] = value;
    }
    setValues(kept);

    return action(formData);
  }

  return (
    <form ref={formRef} action={submitAccountStep} className="space-y-5">
      <FormMessage state={state} />
      <input type="hidden" name="accountType" value="SELLER" />

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("auth.name")} htmlFor="seller-name" error={errors?.name}>
          <Input
            id="seller-name"
            name="name"
            autoComplete="name"
            defaultValue={values.name}
            required
            aria-invalid={errors?.name ? true : undefined}
            aria-describedby={errors?.name ? "seller-name-error" : undefined}
          />
        </Field>

        <Field label={t("auth.email")} htmlFor="seller-email" error={errors?.email}>
          <Input
            id="seller-email"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            defaultValue={values.email}
            required
            aria-invalid={errors?.email ? true : undefined}
            aria-describedby={errors?.email ? "seller-email-error" : undefined}
          />
        </Field>

        <div className="sm:col-span-2">
          <Field
            label={t("auth.phone")}
            htmlFor="seller-phone"
            hint={t("auth.phoneHint")}
            error={errors?.phone}
          >
            <Input
              id="seller-phone"
              name="phone"
              type="tel"
              inputMode="tel"
              placeholder="+255 754 123 456"
              autoComplete="tel"
              defaultValue={values.phone}
              aria-invalid={errors?.phone ? true : undefined}
              aria-describedby={errors?.phone ? "seller-phone-error" : undefined}
            />
          </Field>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={t("auth.password")}
          htmlFor="seller-password"
          hint={t("auth.passwordHint")}
          error={errors?.password}
        >
          <PasswordInput
            id="seller-password"
            name="password"
            autoComplete="new-password"
            required
            minLength={PASSWORD_MIN_LENGTH}
            maxLength={PASSWORD_MAX_LENGTH}
            onInput={checkPasswordMatch}
            aria-invalid={errors?.password ? true : undefined}
            aria-describedby={errors?.password ? "seller-password-error" : undefined}
          />
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            {t("validation.minCharacters", { min: PASSWORD_MIN_LENGTH })}
          </p>
        </Field>

        <Field
          label={t("auth.confirmPassword")}
          htmlFor="seller-confirm-password"
          error={errors?.confirmPassword}
        >
          <PasswordInput
            id="seller-confirm-password"
            name="confirmPassword"
            autoComplete="new-password"
            required
            minLength={PASSWORD_MIN_LENGTH}
            maxLength={PASSWORD_MAX_LENGTH}
            onInput={checkPasswordMatch}
            aria-invalid={errors?.confirmPassword ? true : undefined}
            aria-describedby={errors?.confirmPassword ? "seller-confirm-password-error" : undefined}
          />
        </Field>
      </div>

      <LegalAcceptanceChecks documents={acceptance} heading={t("legal.acceptHeading")} />

      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <SubmitButton pendingLabel={t("common.saving")} className="w-auto">
          {t("studio.onboarding.continue")}
        </SubmitButton>
        <a
          href="/sign-up"
          className="inline-flex items-center gap-1 rounded text-sm text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <ChevronLeft className="size-4" aria-hidden="true" />
          {t("studio.onboarding.back")}
        </a>
      </div>

      {/* The social option the shared wizard offered a seller is kept, with the same two arguments:
          the destination after the emailed code is the server's rule for a SELLER intent, not this
          page's guess. */}
      <SocialSignInButtons providers={socialProviders} role="SELLER" showHint />
    </form>
  );
}
