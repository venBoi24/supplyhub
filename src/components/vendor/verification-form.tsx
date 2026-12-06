"use client";

import { useActionState } from "react";

import { SubmitButton } from "@/components/forms/submit-button";
import { Field } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { Input } from "@/components/ui/input";
import { submitVerificationAction } from "@/features/vendors/verification-actions";
import { initialFormState } from "@/features/identity/form-state";
import { useT } from "@/i18n/client";

export function VerificationForm() {
  const t = useT();
  const [state, action] = useActionState(submitVerificationAction, initialFormState);

  return (
    <form action={action} className="mt-8 grid gap-6">
      <FormMessage state={state} />
      <Field label={t("studio.businessLicence")} htmlFor="businessLicence">
        <Input id="businessLicence" name="businessLicence" type="file" accept=".pdf,image/*" />
      </Field>
      <Field label={t("studio.nida")} htmlFor="nida">
        <Input id="nida" name="nida" type="file" accept=".pdf,image/*" />
      </Field>
      <Field label={t("studio.registrationCert")} htmlFor="registrationCert">
        <Input id="registrationCert" name="registrationCert" type="file" accept=".pdf,image/*" />
      </Field>
      <SubmitButton pendingLabel={t("common.saving")}>
        {t("studio.submitVerification")}
      </SubmitButton>
    </form>
  );
}
