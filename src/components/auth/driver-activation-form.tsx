"use client";

import { useActionState } from "react";

import { PasswordInput } from "@/components/forms/password-input";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { activateDriverAccountAction } from "@/features/delivery/actions";
import { initialFormState } from "@/features/identity/form-state";
import { useT } from "@/i18n/client";

/**
 * The driver's own two moves: choose a password the seller has never seen, and accept
 * the association with the seller named on the screen. Both travel with the one-time
 * token, so the form works without any session.
 */
export function DriverActivationForm({ token, sellerName }: { token: string; sellerName: string }) {
  const t = useT();
  const [state, action] = useActionState(activateDriverAccountAction, initialFormState);
  const errors = state.fieldErrors;

  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="token" value={token} />
      <FormMessage state={state} />

      <Field
        label={t("auth.newPassword")}
        htmlFor="activation-password"
        hint={t("auth.passwordHint")}
        error={errors?.password}
      >
        <PasswordInput
          id="activation-password"
          name="password"
          autoComplete="new-password"
          required
          aria-invalid={errors?.password ? true : undefined}
          aria-describedby={errors?.password ? "activation-password-error" : undefined}
        />
      </Field>

      <Field
        label={t("auth.confirmNewPassword")}
        htmlFor="activation-confirm-password"
        error={errors?.confirmPassword}
      >
        <PasswordInput
          id="activation-confirm-password"
          name="confirmPassword"
          autoComplete="new-password"
          required
          aria-invalid={errors?.confirmPassword ? true : undefined}
          aria-describedby={
            errors?.confirmPassword ? "activation-confirm-password-error" : undefined
          }
        />
      </Field>

      <div className="space-y-2">
        <label
          htmlFor="activation-acknowledge"
          className="flex items-start gap-2.5 text-sm text-foreground"
        >
          <input
            id="activation-acknowledge"
            name="acknowledged"
            type="checkbox"
            value="true"
            required
            className="border-input mt-0.5 size-4 rounded focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
          />
          <span>{t("delivery.activate.acknowledgeLabel", { seller: sellerName })}</span>
        </label>
        {errors?.acknowledged ? (
          <p id="activation-acknowledge-error" className="text-sm text-danger">
            {errors.acknowledged}
          </p>
        ) : null}
      </div>

      <SubmitButton pendingLabel={t("delivery.activate.pending")}>
        {t("delivery.activate.submit")}
      </SubmitButton>
    </form>
  );
}
