"use client";

import { useActionState } from "react";

import { SubmitButton } from "@/components/forms/submit-button";
import { Field } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { Input } from "@/components/ui/input";
import { verifySignInOtpAction } from "@/features/identity/actions";
import { initialFormState } from "@/features/identity/form-state";
import { useT } from "@/i18n/client";

/**
 * `one-time-code` lets the browser fill this from the email on Android, iOS and macOS, so
 * the usual case is one tap. The pattern is advisory; the server re-checks the format.
 *
 * `next` rides along as a hidden field because a pending session does not always know where the
 * visitor was going: a guard can send somebody straight here from a link they were about to open,
 * and that destination belongs to the request rather than to the account. The server re-checks it.
 */
export function OtpForm({ next }: { next?: string }) {
  const t = useT();
  const [state, action] = useActionState(verifySignInOtpAction, initialFormState);
  const codeError = state.fieldErrors?.code;

  return (
    <form action={action} className="space-y-5">
      <FormMessage state={state} />

      {next ? <input type="hidden" name="next" value={next} /> : null}

      <Field label={t("auth.codeLabel")} htmlFor="sign-in-otp-code" error={codeError}>
        <Input
          id="sign-in-otp-code"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d{6}"
          maxLength={6}
          minLength={6}
          placeholder="000000"
          required
          aria-invalid={codeError ? true : undefined}
          aria-describedby={codeError ? "sign-in-otp-code-error" : undefined}
          className="text-center text-lg tracking-[0.4em] tabular-nums"
        />
      </Field>

      <SubmitButton pendingLabel={t("auth.verifyingCode")}>
        {t("auth.verifyCodeSubmit")}
      </SubmitButton>
    </form>
  );
}
