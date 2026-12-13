"use client";

import { useRef, useState, useActionState } from "react";
import { useRouter } from "next/navigation";
import { ShoppingBag, Store, Truck } from "lucide-react";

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
import { LegalAcceptanceChecks } from "@/features/legal/legal-acceptance-form";
import type { LegalAcceptanceControl } from "@/features/legal/ticks";
import { initialFormState } from "@/features/identity/form-state";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@/features/identity/validation";
import { SELLER_ACCOUNT_STEP_HREF } from "@/features/vendors/onboarding";
import { useT } from "@/i18n/client";

const NON_RESTORED_FIELDS = new Set(["password", "confirmPassword"]);

const ROLE = "role";
const BASICS = "basics";
const REVIEW = "review";

/**
 * Step 1 holds nothing but this choice, so no applicant ever fills a form before
 * the flow knows which fields its role actually needs.
 */
const ROLE_OPTIONS = [
  {
    value: "BUYER",
    labelKey: "auth.buyProducts",
    bodyKey: "auth.buyProductsBody",
    icon: ShoppingBag,
  },
  {
    value: "SELLER",
    labelKey: "auth.sellProducts",
    bodyKey: "auth.sellProductsBody",
    icon: Store,
  },
  {
    value: "COURIER",
    labelKey: "auth.courierRole",
    bodyKey: "auth.courierRoleBody",
    icon: Truck,
  },
] as const;

const FIELD_STEP: Record<string, string> = {
  accountType: ROLE,
  name: BASICS,
  email: BASICS,
  phone: BASICS,
  password: BASICS,
  confirmPassword: BASICS,
};

const STEPS: readonly string[] = [ROLE, BASICS, REVIEW];

const STEP_TITLE_KEY: Record<string, string> = {
  [ROLE]: "auth.stepRole",
  [BASICS]: "auth.stepBasics",
  [REVIEW]: "auth.stepReview",
};

const ROLE_LABEL_KEY: Record<string, string> = {
  BUYER: "auth.buyProducts",
  SELLER: "auth.sellProducts",
  COURIER: "auth.courierRole",
};

type ReviewRow = { key: string; label: string; value: string };

function captureTextValues(formData: FormData): Record<string, string> {
  const values: Record<string, string> = {};

  for (const [key, value] of formData.entries()) {
    if (typeof value === "string" && !NON_RESTORED_FIELDS.has(key)) values[key] = value;
  }

  return values;
}

export function SignUpForm({
  initialAccountType,
  socialProviders = [],
  acceptance = [],
}: {
  initialAccountType?: string;
  /** Computed on the server: empty when the Google credentials are not configured. */
  socialProviders?: readonly SocialProviderEntry[];
  /** Computed on the server for the buyer capacity: empty while no document in the pack is published. */
  acceptance?: readonly LegalAcceptanceControl[];
}) {
  const t = useT();
  const [state, action] = useActionState(signUpAction, initialFormState);

  // A validated `?accountType=` deep link may answer step 1 up front; anything
  // else leaves the choice genuinely open instead of pre-filling a guess. Only a buyer can be
  // answered this way: the roles with a page-per-step flow of their own are redirected, in the page
  // above and in `chooseRole` below.
  const [accountType, setAccountType] = useState(() =>
    ROLE_OPTIONS.some((option) => option.value === initialAccountType)
      ? (initialAccountType ?? "")
      : "",
  );
  const router = useRouter();
  const [values, setValues] = useState<Record<string, string>>({});
  const [review, setReview] = useState<Record<string, string>>({});
  const [stepIndex, setStepIndex] = useState(() => (accountType ? 1 : 0));
  const formRef = useRef<HTMLFormElement>(null);
  const errors = state.fieldErrors;
  const steps = STEPS;
  const step = steps[Math.min(stepIndex, steps.length - 1)] ?? ROLE;
  const stepPosition = steps.indexOf(step);

  // Every step stays mounted so uncontrolled answers survive Back/Next, but only
  // the active step is visible and only its inputs are `required`. Marking a
  // hidden input required would block submission on an unfocusable field. A phone
  // number is never required here: the seller and buyer schemas both accept it as
  // optional, and only the courier steps demand one.
  const onStep = (name: string) => FIELD_STEP[name] === step;

  // A failed submission remounts the form so uncontrolled inputs pick up the
  // submitted values again; without this, an applicant loses every typed answer
  // and the selected role on the first server-side validation error.
  const formKey =
    state.status === "error"
      ? `error-${state.message ?? ""}-${Object.keys(errors ?? {}).join("-")}`
      : "fresh";

  // Jump to the step that owns the first server error. Adjusting during render is
  // deliberate: an effect would paint the wrong step first and cascade renders.
  const [handledFormKey, setHandledFormKey] = useState("fresh");
  if (formKey !== handledFormKey) {
    setHandledFormKey(formKey);

    // Only a field this wizard actually owns may move the applicant. Guessing the basics step is how
    // an unrelated server failure — a duplicate email, a rejected document — presented itself as a
    // password problem and bounced someone back to a field they had already filled correctly.
    const firstField = Object.keys(errors ?? {})[0];
    const owner = firstField ? FIELD_STEP[firstField] : undefined;
    const target = owner ? steps.indexOf(owner) : -1;
    if (target >= 0) setStepIndex(target);
  }

  /**
   * The server demands at least 12 characters and two identical entries. Enforcing the same rules
   * here is the actual fix for "finished every step, then thrown back to the password": a weak or
   * mismatched password now stops on the step that owns it, instead of after four more steps of
   * typing and four re-attached documents.
   */
  function checkPasswordMatch() {
    const form = formRef.current;
    if (!form) return;

    const password = form.querySelector<HTMLInputElement>("#sign-up-password");
    const confirm = form.querySelector<HTMLInputElement>("#sign-up-confirm-password");
    if (!password || !confirm) return;

    const mismatched = confirm.value.length > 0 && confirm.value !== password.value;
    confirm.setCustomValidity(mismatched ? t("validation.passwordsDoNotMatch") : "");
  }

  function goToStep(next: number) {
    const clamped = Math.max(0, Math.min(next, steps.length - 1));

    if (steps[clamped] === REVIEW && formRef.current) {
      setReview(captureTextValues(new FormData(formRef.current)));
    }

    setStepIndex(clamped);
  }

  function chooseRole(value: string) {
    // A courier and a seller applicant never get past this component: the page above redirects
    // them, and choosing the role below pushes them there. Both registrations are one URL per step
    // so that answers survive a refresh, a browser-back and a sign-out — none of which an in-page
    // step could offer, and which is what turned a late server error into a jump back to the
    // password field.
    if (value === "COURIER") {
      router.push("/courier/register/account");
      return;
    }

    if (value === "SELLER") {
      router.push(SELLER_ACCOUNT_STEP_HREF);
      return;
    }

    setAccountType(value);

    // Choosing is the action on step 1: store the role and open its details form.
    // Every step stays mounted, so answers typed earlier survive the round trip.
    goToStep(1);
  }

  function handleNext() {
    const form = formRef.current;
    if (!form) return;

    const failing = Array.from(
      form.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("[name]"),
    ).find((element) => {
      const name = element.getAttribute("name") ?? "";
      return FIELD_STEP[name] === step && element.willValidate && !element.checkValidity();
    });

    if (failing) {
      failing.reportValidity();
      return;
    }

    goToStep(stepIndex + 1);
  }

  async function submitSignUp(formData: FormData) {
    setValues(captureTextValues(formData));

    const chosen = formData.get("accountType");
    if (chosen === "BUYER" || chosen === "SELLER") setAccountType(chosen);

    await action(formData);
  }

  const reviewRows: ReviewRow[] = [];
  const addRow = (labelKey: string, name: string) => {
    const raw = review[name] ?? values[name];
    if (!raw) return;

    const value =
      name === "accountType" ? t(ROLE_LABEL_KEY[raw] ?? raw) : raw.replace(/\r?\n/g, ", ");

    reviewRows.push({ key: name, label: t(labelKey), value });
  };

  addRow("auth.name", "name");
  addRow("auth.email", "email");
  addRow("auth.phone", "phone");
  addRow("auth.iWantTo", "accountType");

  return (
    <form ref={formRef} key={formKey} action={submitSignUp} className="space-y-5">
      <FormMessage state={state} />

      <div className="space-y-3">
        <p className="text-xs leading-5 text-muted-foreground">
          {t("auth.stepProgress", { current: stepPosition + 1, total: steps.length })}
        </p>

        {/* Decorative twin of the step count above: a screen reader gets the
            numbers, sighted users get the fill. */}
        <div aria-hidden="true" className="flex gap-1.5">
          {steps.map((name) => (
            <span
              key={name}
              className={[
                "h-1 flex-1 rounded-full transition-colors",
                stepPosition >= steps.indexOf(name) ? "bg-accent" : "bg-border",
              ].join(" ")}
            />
          ))}
        </div>

        <h2
          id="sign-up-step-heading"
          className="font-display text-lg font-semibold tracking-[-0.03em]"
        >
          {t(STEP_TITLE_KEY[step] ?? "auth.stepBasics")}
        </h2>

        {accountType && step !== ROLE ? (
          <p className="text-xs text-muted-foreground">
            {t("auth.selectedRole", { role: t(ROLE_LABEL_KEY[accountType] ?? accountType) })}{" "}
            <button
              type="button"
              onClick={() => goToStep(0)}
              className="rounded-sm font-medium text-accent underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {t("auth.changeRole")}
            </button>
          </p>
        ) : null}
      </div>

      <div hidden={step !== ROLE} className="space-y-4">
        <p className="text-sm leading-6 text-muted-foreground">{t("auth.stepRoleHint")}</p>

        <fieldset className="space-y-3" aria-labelledby="sign-up-step-heading">
          <legend className="sr-only">{t("auth.iWantTo")}</legend>

          {ROLE_OPTIONS.map((option) => {
            const selected = accountType === option.value;
            const Icon = option.icon;

            return (
              <label
                key={option.value}
                className={[
                  "flex cursor-pointer items-start gap-4 rounded-xl border p-4 transition-colors",
                  "focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-background hover:bg-surface-muted",
                  selected ? "border-accent bg-accent-soft" : "border-border bg-surface",
                ].join(" ")}
              >
                <input
                  type="radio"
                  name="accountType"
                  value={option.value}
                  checked={selected}
                  onChange={() => chooseRole(option.value)}
                  required={onStep("accountType")}
                  className="sr-only"
                />
                <span
                  aria-hidden="true"
                  className={[
                    "mt-0.5 grid size-10 shrink-0 place-items-center rounded-[5px] border",
                    selected
                      ? "border-accent/40 bg-surface text-accent"
                      : "border-clay/30 bg-paper text-clay",
                  ].join(" ")}
                >
                  <Icon className="size-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{t(option.labelKey)}</span>
                  <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                    {t(option.bodyKey)}
                  </span>
                </span>
              </label>
            );
          })}
        </fieldset>

        {errors?.accountType ? (
          <p className="text-xs text-danger" role="alert">
            {errors.accountType}
          </p>
        ) : null}

        <SocialSignInButtons providers={socialProviders} role={accountType || undefined} showHint />
      </div>

      <div hidden={step !== BASICS} className="space-y-5">
        <Field label={t("auth.name")} htmlFor="sign-up-name" error={errors?.name}>
          <Input
            id="sign-up-name"
            name="name"
            autoComplete="name"
            defaultValue={values.name}
            required={onStep("name")}
            aria-invalid={errors?.name ? true : undefined}
            aria-describedby={errors?.name ? "sign-up-name-error" : undefined}
          />
        </Field>

        <Field label={t("auth.email")} htmlFor="sign-up-email" error={errors?.email}>
          <Input
            id="sign-up-email"
            name="email"
            type="email"
            autoComplete="email"
            inputMode="email"
            defaultValue={values.email}
            required={onStep("email")}
            aria-invalid={errors?.email ? true : undefined}
            aria-describedby={errors?.email ? "sign-up-email-error" : undefined}
          />
        </Field>

        <Field
          label={t("auth.phone")}
          htmlFor="sign-up-phone"
          hint={t("auth.phoneHint")}
          error={errors?.phone}
        >
          <Input
            id="sign-up-phone"
            name="phone"
            type="tel"
            autoComplete="tel"
            inputMode="tel"
            placeholder="+255 754 123 456"
            defaultValue={values.phone}
            aria-invalid={errors?.phone ? true : undefined}
            aria-describedby={errors?.phone ? "sign-up-phone-error" : undefined}
          />
        </Field>

        <Field
          label={t("auth.password")}
          htmlFor="sign-up-password"
          hint={t("auth.passwordHint")}
          error={errors?.password}
        >
          <PasswordInput
            id="sign-up-password"
            name="password"
            autoComplete="new-password"
            required={onStep("password")}
            minLength={PASSWORD_MIN_LENGTH}
            maxLength={PASSWORD_MAX_LENGTH}
            onInput={checkPasswordMatch}
            aria-invalid={errors?.password ? true : undefined}
            aria-describedby={errors?.password ? "sign-up-password-error" : undefined}
          />
        </Field>

        <Field
          label={t("auth.confirmPassword")}
          htmlFor="sign-up-confirm-password"
          error={errors?.confirmPassword}
        >
          <PasswordInput
            id="sign-up-confirm-password"
            name="confirmPassword"
            autoComplete="new-password"
            required={onStep("confirmPassword")}
            minLength={PASSWORD_MIN_LENGTH}
            maxLength={PASSWORD_MAX_LENGTH}
            onInput={checkPasswordMatch}
            aria-invalid={errors?.confirmPassword ? true : undefined}
            aria-describedby={
              errors?.confirmPassword ? "sign-up-confirm-password-error" : undefined
            }
          />
        </Field>
      </div>

      {step === REVIEW ? (
        <dl className="space-y-2 rounded-xl border border-border p-4 text-sm">
          {reviewRows.length > 0 ? (
            reviewRows.map((row) => (
              <div key={row.key} className="flex flex-wrap justify-between gap-2">
                <dt className="text-xs text-muted-foreground">{row.label}</dt>
                <dd className="max-w-full text-right break-words">{row.value}</dd>
              </div>
            ))
          ) : (
            <p className="text-xs text-muted-foreground">{t("auth.stepIncomplete")}</p>
          )}
        </dl>
      ) : null}

      {step === REVIEW ? (
        <LegalAcceptanceChecks documents={acceptance} heading={t("legal.acceptHeading")} />
      ) : null}

      {/* Choosing is how step 1 normally advances, so the row only appears there after someone
          presses "Change": a radio that is already selected fires no change event, and without this
          row a buyer who stepped back could not step forward again. */}
      {step !== ROLE || accountType ? (
        <div className="flex flex-wrap items-center gap-3">
          {stepIndex > 0 && step !== ROLE ? (
            <button
              type="button"
              onClick={() => goToStep(stepIndex - 1)}
              className="rounded-lg border border-border px-4 py-2 text-sm hover:bg-surface-muted"
            >
              {t("common.back")}
            </button>
          ) : null}

          {step === REVIEW ? (
            <SubmitButton pendingLabel={t("auth.creatingAccount")}>
              {t("auth.createAnAccount")}
            </SubmitButton>
          ) : (
            <button
              type="button"
              onClick={handleNext}
              className="rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground hover:bg-primary/90"
            >
              {t("common.next")}
            </button>
          )}
        </div>
      ) : null}
    </form>
  );
}
