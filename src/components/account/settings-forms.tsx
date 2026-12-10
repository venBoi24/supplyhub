"use client";

import { useActionState } from "react";

import { SubmitButton } from "@/components/forms/submit-button";
import { PasswordInput } from "@/components/forms/password-input";
import { Field } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { Input } from "@/components/ui/input";
import { changePasswordAction, updateAccountProfileAction } from "@/features/identity/actions";
import { initialFormState } from "@/features/identity/form-state";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@/features/identity/validation";
import { useT } from "@/i18n/client";

/**
 * Name and phone belong to the signed-in account, so the form carries no identifiers —
 * the server action takes the id from the session. The phone keeps its stored value as
 * the default, and clearing the field really does clear it.
 */
export function ProfileForm({ name, phone }: { name: string; phone: string | null }) {
  const t = useT();
  const [state, action] = useActionState(updateAccountProfileAction, initialFormState);

  return (
    <form action={action} className="space-y-5">
      <FormMessage state={state} />

      <Field
        label={t("account.settings.nameLabel")}
        htmlFor="account-name"
        hint={t("account.settings.nameHint")}
        error={state.fieldErrors?.name}
      >
        <Input
          id="account-name"
          name="name"
          defaultValue={name}
          autoComplete="name"
          maxLength={80}
          required
          aria-invalid={state.fieldErrors?.name ? true : undefined}
          aria-describedby={state.fieldErrors?.name ? "account-name-error" : undefined}
        />
      </Field>

      <Field
        label={t("account.settings.phoneLabel")}
        htmlFor="account-phone"
        hint={t("account.settings.phoneHint")}
        error={state.fieldErrors?.phone}
      >
        <Input
          id="account-phone"
          name="phone"
          type="tel"
          defaultValue={phone ?? ""}
          autoComplete="tel"
          maxLength={24}
          placeholder={t("account.settings.phonePlaceholder")}
          aria-invalid={state.fieldErrors?.phone ? true : undefined}
          aria-describedby={state.fieldErrors?.phone ? "account-phone-error" : undefined}
        />
      </Field>

      <SubmitButton
        pendingLabel={t("account.settings.savingProfile")}
        variant="accent"
        className="w-fit"
      >
        {t("account.settings.saveProfile")}
      </SubmitButton>
    </form>
  );
}

/**
 * Changing a password proves the current one, then invalidates every issued session —
 * including this browser's — which is why the action ends by signing the visitor out.
 *
 * The two new-password fields carry the same client-side length gate as sign-up, so a short
 * password is stopped where it is typed rather than after the round trip. "Current password"
 * is deliberately left ungated: an account created before the 12-character rule has to be able
 * to type its old value.
 */
export function PasswordForm() {
  const t = useT();
  const [state, action] = useActionState(changePasswordAction, initialFormState);

  return (
    <form action={action} className="space-y-5">
      <FormMessage state={state} />

      <Field
        label={t("account.settings.currentPasswordLabel")}
        htmlFor="account-current-password"
        error={state.fieldErrors?.currentPassword}
      >
        <Input
          id="account-current-password"
          name="currentPassword"
          type="password"
          autoComplete="current-password"
          maxLength={128}
          required
          aria-invalid={state.fieldErrors?.currentPassword ? true : undefined}
          aria-describedby={
            state.fieldErrors?.currentPassword ? "account-current-password-error" : undefined
          }
        />
      </Field>

      <Field
        label={t("account.settings.newPasswordLabel")}
        htmlFor="account-new-password"
        hint={t("account.settings.passwordHint")}
        error={state.fieldErrors?.password}
      >
        <PasswordInput
          id="account-new-password"
          name="password"
          autoComplete="new-password"
          minLength={PASSWORD_MIN_LENGTH}
          maxLength={PASSWORD_MAX_LENGTH}
          required
          aria-invalid={state.fieldErrors?.password ? true : undefined}
          aria-describedby={state.fieldErrors?.password ? "account-new-password-error" : undefined}
        />
      </Field>

      <Field
        label={t("account.settings.confirmPasswordLabel")}
        htmlFor="account-confirm-password"
        error={state.fieldErrors?.confirmPassword}
      >
        <PasswordInput
          id="account-confirm-password"
          name="confirmPassword"
          autoComplete="new-password"
          minLength={PASSWORD_MIN_LENGTH}
          maxLength={PASSWORD_MAX_LENGTH}
          required
          aria-invalid={state.fieldErrors?.confirmPassword ? true : undefined}
          aria-describedby={
            state.fieldErrors?.confirmPassword ? "account-confirm-password-error" : undefined
          }
        />
      </Field>

      <SubmitButton
        pendingLabel={t("account.settings.changingPassword")}
        variant="accent"
        className="w-fit"
      >
        {t("account.settings.changePassword")}
      </SubmitButton>
    </form>
  );
}
