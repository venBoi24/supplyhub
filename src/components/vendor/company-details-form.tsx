"use client";

import { useActionState, useCallback, useRef, useState, type FormEvent } from "react";

import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Textarea } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { saveCompanyStepAction } from "@/features/vendors/onboarding-actions";
import { BUSINESS_TYPES, COMPANY_STEP_LIMITS } from "@/features/vendors/onboarding";
import { DraftSaveIndicator, useOnboardingDraft } from "@/features/vendors/draft-autosave";
import { initialFormState } from "@/features/identity/form-state";
import { useT } from "@/i18n/client";

/**
 * Onboarding step two: who the business is. This used to be a section inside the studio
 * profile, writing `vendors.name` — the same column the shop form wrote, so the two overwrote
 * each other. It now owns `vendors.companyName`, the department selection, the business
 * description and the free-text note.
 *
 * Every limit comes from `COMPANY_STEP_LIMITS`, the same object the Zod schema at
 * `saveCompanyStepAction` reads, so the browser and the server refuse the same input.
 *
 * Two writes run from this form. Typing auto-saves a draft through `/api/vendor/onboarding/draft`,
 * which stores the text and nothing else; `Continue` submits the full step and is what completes
 * it. A draft cannot complete a step, so a seller who types then closes the tab keeps their words,
 * and a seller who has not finished cannot be pushed into the next step by accident.
 */
export function CompanyDetailsForm({
  defaultCompanyName,
  defaultBusinessType,
  defaultDescription,
  defaultAdditional,
  defaultDepartmentIds,
  departments,
}: {
  defaultCompanyName: string;
  defaultBusinessType: string | null;
  defaultDescription: string | null;
  defaultAdditional: string | null;
  defaultDepartmentIds: string[];
  departments: { id: string; name: string }[];
}) {
  const t = useT();
  const [state, action] = useActionState(saveCompanyStepAction, initialFormState);
  const errors = state.fieldErrors;
  const formRef = useRef<HTMLFormElement | null>(null);
  const [businessType, setBusinessType] = useState(defaultBusinessType ?? "");
  const [selected, setSelected] = useState<Set<string>>(new Set(defaultDepartmentIds));
  const [needsDepartments, setNeedsDepartments] = useState(false);

  // Read from the live form instead of mirroring every field into React state: the text inputs are
  // uncontrolled, and `FormData` reports exactly what the browser would have submitted — including
  // the ticked departments, whose checkedness React keeps in step with `selected`.
  const collect = useCallback(() => {
    const form = formRef.current;
    if (!form) return {};
    const data = new FormData(form);

    return {
      companyName: String(data.get("companyName") ?? ""),
      businessType: String(data.get("businessType") ?? ""),
      businessTypeOther: String(data.get("businessTypeOther") ?? ""),
      businessDescription: String(data.get("businessDescription") ?? ""),
      additionalDetails: String(data.get("additionalDetails") ?? ""),
      departmentIds: data.getAll("departmentIds").map(String),
    };
  }, []);

  const draft = useOnboardingDraft("company", collect);

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      // Choosing anything answers the complaint; keeping it up would trap the seller on a
      // message they have already fixed.
      if (next.size > 0) setNeedsDepartments(false);
      return next;
    });
  }

  // A checkbox group is the one rule HTML cannot express on its own — `required` would demand
  // every box be ticked. The server still decides; this only stops a pointless round trip and
  // puts the focus where the answer belongs.
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    // Anything still inside the debounce window belongs to the save this submit is starting, and
    // if the step rules reject the form the draft write is what keeps the typing safe.
    draft.flush();

    if (selected.size === 0) {
      event.preventDefault();
      setNeedsDepartments(true);
      event.currentTarget
        .querySelectorAll<HTMLInputElement>('input[name="departmentIds"]')
        .item(0)
        ?.focus();
    }
  }

  const companyNameError = errors?.companyName ?? draft.fieldErrors.companyName;
  const businessTypeError = errors?.businessType ?? draft.fieldErrors.businessType;
  const businessTypeOtherError = errors?.businessTypeOther ?? draft.fieldErrors.businessTypeOther;
  const businessDescriptionError =
    errors?.businessDescription ?? draft.fieldErrors.businessDescription;
  const additionalDetailsError = errors?.additionalDetails ?? draft.fieldErrors.additionalDetails;
  const departmentError =
    errors?.departmentIds ??
    draft.fieldErrors.departmentIds ??
    (needsDepartments ? t("validation.chooseCategories") : undefined);
  const selectedCount = t("studio.intendedProductsSelected", {
    count: selected.size,
    max: COMPANY_STEP_LIMITS.departments.max,
  });

  return (
    <form
      ref={formRef}
      action={action}
      onSubmit={handleSubmit}
      onInput={draft.markDirty}
      onChange={draft.markDirty}
      className="space-y-6"
      noValidate={false}
    >
      <FormMessage state={state} />

      <section className="space-y-4">
        <h2 className="font-display text-lg font-medium tracking-[-0.01em]">
          {t("studio.companyInfo")}
        </h2>
        <Field label={t("studio.companyName")} htmlFor="companyName" error={companyNameError}>
          <Input
            id="companyName"
            name="companyName"
            defaultValue={defaultCompanyName}
            required
            minLength={COMPANY_STEP_LIMITS.companyName.min}
            maxLength={COMPANY_STEP_LIMITS.companyName.max}
            aria-invalid={companyNameError ? true : undefined}
            aria-describedby={companyNameError ? "companyName-error" : undefined}
          />
        </Field>
        <Field label={t("studio.businessType")} htmlFor="businessType" error={businessTypeError}>
          <Select
            id="businessType"
            name="businessType"
            value={businessType}
            onChange={(e) => setBusinessType(e.target.value)}
            required
            aria-invalid={businessTypeError ? true : undefined}
            aria-describedby={businessTypeError ? "businessType-error" : undefined}
          >
            <option value="">{t("common.select")}</option>
            {BUSINESS_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </Select>
        </Field>
        {businessType === "Other" ? (
          <Field
            label={t("studio.specifyBusinessType")}
            htmlFor="businessTypeOther"
            error={businessTypeOtherError}
          >
            <Input
              id="businessTypeOther"
              name="businessTypeOther"
              maxLength={COMPANY_STEP_LIMITS.businessTypeOther.max}
              aria-invalid={businessTypeOtherError ? true : undefined}
              aria-describedby={businessTypeOtherError ? "businessTypeOther-error" : undefined}
            />
          </Field>
        ) : null}
        <Field
          label={t("studio.businessDescription")}
          htmlFor="businessDescription"
          error={businessDescriptionError}
        >
          <Textarea
            id="businessDescription"
            name="businessDescription"
            defaultValue={defaultDescription ?? ""}
            required
            minLength={COMPANY_STEP_LIMITS.businessDescription.min}
            maxLength={COMPANY_STEP_LIMITS.businessDescription.max}
            className="min-h-32"
            aria-invalid={businessDescriptionError ? true : undefined}
            aria-describedby={businessDescriptionError ? "businessDescription-error" : undefined}
          />
        </Field>
      </section>

      <section className="space-y-4">
        <h2 className="font-display text-lg font-medium tracking-[-0.01em]">
          {t("studio.intendedProducts")}
        </h2>
        <p className="text-sm text-muted-foreground">{t("studio.intendedProductsBody")}</p>
        <div
          role="group"
          aria-labelledby="intendedProducts-label"
          aria-describedby={departmentError ? "departmentIds-error" : "intendedProducts-count"}
        >
          <span id="intendedProducts-label" className="sr-only">
            {t("studio.intendedProducts")}
          </span>
          <div className="grid gap-2 sm:grid-cols-2">
            {departments.map((department) => (
              <label
                key={department.id}
                className="flex items-center gap-3 rounded-lg border border-border bg-surface p-3 text-sm focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-background"
              >
                <input
                  type="checkbox"
                  name="departmentIds"
                  value={department.id}
                  checked={selected.has(department.id)}
                  onChange={() => toggle(department.id)}
                  aria-invalid={departmentError ? true : undefined}
                  className="size-4 rounded border-border"
                />
                {department.name}
              </label>
            ))}
          </div>
          <p id="intendedProducts-count" className="mt-2 text-xs text-muted-foreground">
            {selectedCount}
          </p>
          {departmentError ? (
            <p id="departmentIds-error" role="alert" className="mt-1 text-sm text-danger">
              {departmentError}
            </p>
          ) : null}
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="font-display text-lg font-medium tracking-[-0.01em]">
          {t("studio.additionalBusinessInfo")}
        </h2>
        <Field
          label={t("studio.additionalDetails")}
          htmlFor="additionalDetails"
          hint={t("common.optional")}
          error={additionalDetailsError}
        >
          <Textarea
            id="additionalDetails"
            name="additionalDetails"
            defaultValue={defaultAdditional ?? ""}
            maxLength={COMPANY_STEP_LIMITS.additionalDetails.max}
            className="min-h-24"
            aria-invalid={additionalDetailsError ? true : undefined}
            aria-describedby={additionalDetailsError ? "additionalDetails-error" : undefined}
          />
        </Field>
      </section>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <SubmitButton pendingLabel={t("common.saving")} className="w-auto">
          {t("studio.onboarding.continue")}
        </SubmitButton>
        {/* The button completes the step; this is the seller seeing that typing alone is kept. */}
        <DraftSaveIndicator draft={draft} />
      </div>
    </form>
  );
}
