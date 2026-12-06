"use client";

import { useRef } from "react";

import { SubmitButton } from "@/components/forms/submit-button";
import { FormMessage } from "@/components/ui/form-message";
import { useActionState } from "react";
import { DocumentCapture } from "@/components/vendor/document-capture";
import { submitVerificationAction } from "@/features/vendors/verification-actions";
import { initialFormState } from "@/features/identity/form-state";
import { useT } from "@/i18n/client";

export function VerificationCaptureForm() {
  const t = useT();
  const [state, action] = useActionState(submitVerificationAction, initialFormState);
  const businessRef = useRef<HTMLInputElement | null>(null);
  const nidaRef = useRef<HTMLInputElement | null>(null);
  const regRef = useRef<HTMLInputElement | null>(null);

  return (
    <form action={action} className="mt-8 grid gap-6">
      <FormMessage state={state} />
      <input ref={businessRef} type="file" name="businessLicence" className="hidden" />
      <input ref={nidaRef} type="file" name="nida" className="hidden" />
      <input ref={regRef} type="file" name="registrationCert" className="hidden" />

      <DocumentCapture
        label={t("studio.businessLicence")}
        fieldName="businessLicence"
        inputRef={businessRef}
      />
      <DocumentCapture label={t("studio.nida")} fieldName="nida" inputRef={nidaRef} />
      <DocumentCapture
        label={t("studio.registrationCert")}
        fieldName="registrationCert"
        inputRef={regRef}
      />

      <SubmitButton pendingLabel={t("common.saving")}>
        {t("studio.submitVerification")}
      </SubmitButton>
    </form>
  );
}
