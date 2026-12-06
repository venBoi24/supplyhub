"use client";

import { useRef, useState } from "react";
import { useActionState, type ChangeEvent } from "react";
import { ShoppingBag, Store, Truck } from "lucide-react";

import {
  SocialSignInButtons,
  type SocialProviderEntry,
} from "@/components/auth/social-sign-in-buttons";
import { PasswordInput } from "@/components/forms/password-input";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Textarea } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { Select } from "@/components/ui/select";
import { signUpAction } from "@/features/identity/actions";
import { initialFormState } from "@/features/identity/form-state";
import { useT } from "@/i18n/client";

const COURIER_DOCUMENT_ACCEPT = "image/jpeg,image/png,image/webp,application/pdf";

const NON_RESTORED_FIELDS = new Set(["password", "confirmPassword"]);

const ROLE = "role";
const BASICS = "basics";
const PERSONAL = "personal";
const IDENTITY = "identity";
const VEHICLE = "vehicle";
const SERVICE = "service";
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
  legalName: PERSONAL,
  dateOfBirth: PERSONAL,
  residentialAddress: PERSONAL,
  nationalId: IDENTITY,
  drivingLicence: IDENTITY,
  drivingLicenceNumber: IDENTITY,
  licenceClass: IDENTITY,
  nationalIdNumber: IDENTITY,
  vehicleType: VEHICLE,
  vehicleMake: VEHICLE,
  vehicleModel: VEHICLE,
  vehiclePlateNumber: VEHICLE,
  vehicleCapacityKg: VEHICLE,
  vehicleCountryCode: VEHICLE,
  vehiclePhoto: VEHICLE,
  vehicleRegistration: VEHICLE,
  region: SERVICE,
  district: SERVICE,
  availabilityPreference: SERVICE,
  serviceAreas: SERVICE,
  emergencyContactName: SERVICE,
  emergencyContactPhone: SERVICE,
  experienceNote: SERVICE,
};

const STEP_ORDER_COURIER: readonly string[] = [
  ROLE,
  BASICS,
  PERSONAL,
  IDENTITY,
  VEHICLE,
  SERVICE,
  REVIEW,
];
const STEP_ORDER_ACCOUNT: readonly string[] = [ROLE, BASICS, REVIEW];

const STEP_TITLE_KEY: Record<string, string> = {
  [ROLE]: "auth.stepRole",
  [BASICS]: "auth.stepBasics",
  [PERSONAL]: "auth.courierSectionPersonal",
  [IDENTITY]: "auth.courierSectionIdentity",
  [VEHICLE]: "auth.courierSectionVehicle",
  [SERVICE]: "auth.courierSectionService",
  [REVIEW]: "auth.stepReview",
};

const ROLE_LABEL_KEY: Record<string, string> = {
  BUYER: "auth.buyProducts",
  SELLER: "auth.sellProducts",
  COURIER: "auth.courierRole",
};

const DOCUMENT_LABEL_KEY: Record<string, string> = {
  nationalId: "auth.nationalIdDocument",
  drivingLicence: "auth.drivingLicenceDocument",
  vehiclePhoto: "auth.vehiclePhoto",
  vehicleRegistration: "auth.vehicleRegistrationDocument",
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
}: {
  initialAccountType?: string;
  /** Computed on the server: empty when the Google credentials are not configured. */
  socialProviders?: readonly SocialProviderEntry[];
}) {
  const t = useT();
  const [state, action] = useActionState(signUpAction, initialFormState);

  // A validated `?accountType=` deep link may answer step 1 up front; anything
  // else leaves the choice genuinely open instead of pre-filling a guess.
  const [accountType, setAccountType] = useState(() =>
    ROLE_OPTIONS.some((option) => option.value === initialAccountType)
      ? (initialAccountType ?? "")
      : "",
  );
  const [values, setValues] = useState<Record<string, string>>({});
  const [review, setReview] = useState<Record<string, string>>({});
  const [docs, setDocs] = useState<Record<string, string>>({});
  const [stepIndex, setStepIndex] = useState(() => (accountType ? 1 : 0));
  const formRef = useRef<HTMLFormElement>(null);
  const errors = state.fieldErrors;
  const isCourier = accountType === "COURIER";
  const steps = isCourier ? STEP_ORDER_COURIER : STEP_ORDER_ACCOUNT;
  const step = steps[Math.min(stepIndex, steps.length - 1)] ?? ROLE;
  const stepPosition = steps.indexOf(step);

  // Every step stays mounted so uncontrolled answers survive Back/Next, but only
  // the active step is visible and only its inputs are `required`. Marking a
  // hidden input required would block submission on an unfocusable field.
  const onStep = (name: string) => FIELD_STEP[name] === step;

  // A failed submission remounts the form so uncontrolled inputs pick up the
  // submitted values again; without this, a courier loses every typed answer and
  // the selected role on the first server-side validation error.
  const formKey =
    state.status === "error"
      ? `error-${state.message ?? ""}-${Object.keys(errors ?? {}).join("-")}`
      : "fresh";

  // Jump to the step that owns the first server error. Adjusting during render is
  // deliberate: an effect would paint the wrong step first and cascade renders.
  const [handledFormKey, setHandledFormKey] = useState("fresh");
  if (formKey !== handledFormKey) {
    setHandledFormKey(formKey);

    // The remounted inputs are fresh, so every file picker is empty again and the
    // browser cannot restore it. Forget the names instead of listing ghosts.
    setDocs({});

    const firstField = Object.keys(errors ?? {})[0];
    const target = firstField ? steps.indexOf(FIELD_STEP[firstField] ?? BASICS) : -1;
    if (target >= 0) setStepIndex(target);
  }

  function recordDocument(name: string) {
    return (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];

      setDocs((previous) => {
        const next = { ...previous };
        if (file) next[name] = file.name;
        else delete next[name];

        return next;
      });
    };
  }

  function goToStep(next: number) {
    const clamped = Math.max(0, Math.min(next, steps.length - 1));

    if (steps[clamped] === REVIEW && formRef.current) {
      setReview(captureTextValues(new FormData(formRef.current)));
    }

    setStepIndex(clamped);
  }

  function chooseRole(value: string) {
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
    if (chosen === "BUYER" || chosen === "SELLER" || chosen === "COURIER") setAccountType(chosen);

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

  if (isCourier) {
    addRow("auth.legalName", "legalName");
    addRow("auth.dateOfBirth", "dateOfBirth");
    addRow("auth.residentialAddress", "residentialAddress");
    addRow("auth.drivingLicenceNumber", "drivingLicenceNumber");
    addRow("auth.licenceClass", "licenceClass");
    addRow("auth.nationalIdNumber", "nationalIdNumber");
    addRow("auth.vehicleType", "vehicleType");
    addRow("auth.vehicleMake", "vehicleMake");
    addRow("auth.vehicleModel", "vehicleModel");
    addRow("auth.vehiclePlateNumber", "vehiclePlateNumber");
    addRow("auth.vehicleCapacityKg", "vehicleCapacityKg");
    addRow("auth.vehicleCountryCode", "vehicleCountryCode");
    addRow("auth.serviceRegion", "region");
    addRow("auth.serviceDistrict", "district");
    addRow("auth.availabilityPreference", "availabilityPreference");
    addRow("auth.courierServiceAreas", "serviceAreas");
    addRow("auth.emergencyContactName", "emergencyContactName");
    addRow("auth.emergencyContactPhone", "emergencyContactPhone");
    addRow("auth.courierExperienceNote", "experienceNote");

    const attached = Object.entries(docs);
    reviewRows.push({
      key: "documents",
      label: t("auth.courierDocumentsSummary"),
      value: attached.length
        ? attached
            .map(([field, fileName]) => `${t(DOCUMENT_LABEL_KEY[field] ?? field)}: ${fileName}`)
            .join(", ")
        : t("auth.courierDocumentsNone"),
    });
  }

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
            required={isCourier && onStep("phone")}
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
            aria-invalid={errors?.confirmPassword ? true : undefined}
            aria-describedby={
              errors?.confirmPassword ? "sign-up-confirm-password-error" : undefined
            }
          />
        </Field>
      </div>

      {isCourier ? (
        <>
          <div hidden={step !== PERSONAL} className="space-y-4">
            <Notice>{t("auth.courierAccountNote")}</Notice>

            <Field
              label={t("auth.legalName")}
              htmlFor="sign-up-legal-name"
              error={errors?.legalName}
            >
              <Input
                id="sign-up-legal-name"
                name="legalName"
                autoComplete="name"
                defaultValue={values.legalName}
                required={onStep("legalName")}
                aria-invalid={errors?.legalName ? true : undefined}
                aria-describedby={errors?.legalName ? "sign-up-legal-name-error" : undefined}
              />
            </Field>

            <Field
              label={t("auth.dateOfBirth")}
              htmlFor="sign-up-date-of-birth"
              hint={t("common.optional")}
              error={errors?.dateOfBirth}
            >
              <Input
                id="sign-up-date-of-birth"
                name="dateOfBirth"
                type="date"
                autoComplete="bday"
                defaultValue={values.dateOfBirth}
                aria-invalid={errors?.dateOfBirth ? true : undefined}
                aria-describedby={errors?.dateOfBirth ? "sign-up-date-of-birth-error" : undefined}
              />
            </Field>

            <Field
              label={t("auth.residentialAddress")}
              htmlFor="sign-up-residential-address"
              error={errors?.residentialAddress}
            >
              <Textarea
                id="sign-up-residential-address"
                name="residentialAddress"
                autoComplete="street-address"
                defaultValue={values.residentialAddress}
                required={onStep("residentialAddress")}
                aria-invalid={errors?.residentialAddress ? true : undefined}
                aria-describedby={
                  errors?.residentialAddress ? "sign-up-residential-address-error" : undefined
                }
              />
            </Field>
          </div>

          <div hidden={step !== IDENTITY} className="space-y-4">
            <p className="text-xs leading-5 text-muted-foreground">
              {t("auth.courierDocumentsHint")}
            </p>
            <p className="text-xs leading-5 text-muted-foreground">
              {t("auth.documentsReattachNote")}
            </p>

            <Field
              label={t("auth.nationalIdDocument")}
              htmlFor="sign-up-national-id"
              error={errors?.nationalId}
            >
              <Input
                id="sign-up-national-id"
                name="nationalId"
                type="file"
                onChange={recordDocument("nationalId")}
                required={onStep("nationalId")}
                accept={COURIER_DOCUMENT_ACCEPT}
                aria-invalid={errors?.nationalId ? true : undefined}
                aria-describedby={errors?.nationalId ? "sign-up-national-id-error" : undefined}
              />
            </Field>

            <Field
              label={t("auth.drivingLicenceDocument")}
              htmlFor="sign-up-driving-licence"
              hint={t("common.optional")}
              error={errors?.drivingLicence}
            >
              <Input
                id="sign-up-driving-licence"
                name="drivingLicence"
                type="file"
                onChange={recordDocument("drivingLicence")}
                accept={COURIER_DOCUMENT_ACCEPT}
                aria-invalid={errors?.drivingLicence ? true : undefined}
                aria-describedby={
                  errors?.drivingLicence ? "sign-up-driving-licence-error" : undefined
                }
              />
            </Field>

            <Field
              label={t("auth.drivingLicenceNumber")}
              htmlFor="sign-up-driving-licence-number"
              hint={t("common.optional")}
              error={errors?.drivingLicenceNumber}
            >
              <Input
                id="sign-up-driving-licence-number"
                name="drivingLicenceNumber"
                defaultValue={values.drivingLicenceNumber}
                aria-invalid={errors?.drivingLicenceNumber ? true : undefined}
                aria-describedby={
                  errors?.drivingLicenceNumber ? "sign-up-driving-licence-number-error" : undefined
                }
              />
            </Field>

            <Field
              label={t("auth.licenceClass")}
              htmlFor="sign-up-licence-class"
              hint={t("common.optional")}
              error={errors?.licenceClass}
            >
              <Input
                id="sign-up-licence-class"
                name="licenceClass"
                defaultValue={values.licenceClass}
                aria-invalid={errors?.licenceClass ? true : undefined}
                aria-describedby={errors?.licenceClass ? "sign-up-licence-class-error" : undefined}
              />
            </Field>

            <Field
              label={t("auth.nationalIdNumber")}
              htmlFor="sign-up-national-id-number"
              hint={t("common.optional")}
              error={errors?.nationalIdNumber}
            >
              <Input
                id="sign-up-national-id-number"
                name="nationalIdNumber"
                autoComplete="off"
                defaultValue={values.nationalIdNumber}
                aria-invalid={errors?.nationalIdNumber ? true : undefined}
                aria-describedby={
                  errors?.nationalIdNumber ? "sign-up-national-id-number-error" : undefined
                }
              />
            </Field>
          </div>

          <div hidden={step !== VEHICLE} className="space-y-4">
            <Field
              label={t("auth.vehicleType")}
              htmlFor="sign-up-vehicle-type"
              error={errors?.vehicleType}
            >
              <Select
                id="sign-up-vehicle-type"
                name="vehicleType"
                defaultValue={values.vehicleType}
                required={onStep("vehicleType")}
                aria-invalid={errors?.vehicleType ? true : undefined}
                aria-describedby={errors?.vehicleType ? "sign-up-vehicle-type-error" : undefined}
              >
                <option value="">{t("auth.chooseVehicleType")}</option>
                <option value="BICYCLE">{t("delivery.statuses.vehicle.BICYCLE")}</option>
                <option value="MOTORCYCLE">{t("delivery.statuses.vehicle.MOTORCYCLE")}</option>
                <option value="CAR">{t("delivery.statuses.vehicle.CAR")}</option>
                <option value="VAN">{t("delivery.statuses.vehicle.VAN")}</option>
                <option value="TRUCK">{t("delivery.statuses.vehicle.TRUCK")}</option>
                <option value="OTHER">{t("delivery.statuses.vehicle.OTHER")}</option>
              </Select>
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label={t("auth.vehicleMake")}
                htmlFor="sign-up-vehicle-make"
                hint={t("common.optional")}
                error={errors?.vehicleMake}
              >
                <Input
                  id="sign-up-vehicle-make"
                  name="vehicleMake"
                  defaultValue={values.vehicleMake}
                  aria-invalid={errors?.vehicleMake ? true : undefined}
                  aria-describedby={errors?.vehicleMake ? "sign-up-vehicle-make-error" : undefined}
                />
              </Field>

              <Field
                label={t("auth.vehicleModel")}
                htmlFor="sign-up-vehicle-model"
                hint={t("common.optional")}
                error={errors?.vehicleModel}
              >
                <Input
                  id="sign-up-vehicle-model"
                  name="vehicleModel"
                  defaultValue={values.vehicleModel}
                  aria-invalid={errors?.vehicleModel ? true : undefined}
                  aria-describedby={
                    errors?.vehicleModel ? "sign-up-vehicle-model-error" : undefined
                  }
                />
              </Field>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label={t("auth.vehiclePlateNumber")}
                htmlFor="sign-up-vehicle-plate"
                hint={t("common.optional")}
                error={errors?.vehiclePlateNumber}
              >
                <Input
                  id="sign-up-vehicle-plate"
                  name="vehiclePlateNumber"
                  defaultValue={values.vehiclePlateNumber}
                  aria-invalid={errors?.vehiclePlateNumber ? true : undefined}
                  aria-describedby={
                    errors?.vehiclePlateNumber ? "sign-up-vehicle-plate-error" : undefined
                  }
                />
              </Field>

              <Field
                label={t("auth.vehicleCapacityKg")}
                htmlFor="sign-up-vehicle-capacity"
                hint={t("common.optional")}
                error={errors?.vehicleCapacityKg}
              >
                <Input
                  id="sign-up-vehicle-capacity"
                  name="vehicleCapacityKg"
                  inputMode="decimal"
                  defaultValue={values.vehicleCapacityKg}
                  aria-invalid={errors?.vehicleCapacityKg ? true : undefined}
                  aria-describedby={
                    errors?.vehicleCapacityKg ? "sign-up-vehicle-capacity-error" : undefined
                  }
                />
              </Field>

              <Field
                label={t("auth.vehicleCountryCode")}
                htmlFor="sign-up-vehicle-country"
                error={errors?.vehicleCountryCode}
              >
                <Input
                  id="sign-up-vehicle-country"
                  name="vehicleCountryCode"
                  defaultValue={values.vehicleCountryCode ?? "TZ"}
                  maxLength={2}
                  autoComplete="country"
                  aria-invalid={errors?.vehicleCountryCode ? true : undefined}
                  aria-describedby={
                    errors?.vehicleCountryCode ? "sign-up-vehicle-country-error" : undefined
                  }
                />
              </Field>
            </div>

            <Field
              label={t("auth.vehiclePhoto")}
              htmlFor="sign-up-vehicle-photo"
              hint={t("common.optional")}
              error={errors?.vehiclePhoto}
            >
              <Input
                id="sign-up-vehicle-photo"
                name="vehiclePhoto"
                type="file"
                onChange={recordDocument("vehiclePhoto")}
                accept={COURIER_DOCUMENT_ACCEPT}
                aria-invalid={errors?.vehiclePhoto ? true : undefined}
                aria-describedby={errors?.vehiclePhoto ? "sign-up-vehicle-photo-error" : undefined}
              />
            </Field>

            <Field
              label={t("auth.vehicleRegistrationDocument")}
              htmlFor="sign-up-vehicle-registration"
              hint={t("common.optional")}
              error={errors?.vehicleRegistration}
            >
              <Input
                id="sign-up-vehicle-registration"
                name="vehicleRegistration"
                type="file"
                onChange={recordDocument("vehicleRegistration")}
                accept={COURIER_DOCUMENT_ACCEPT}
                aria-invalid={errors?.vehicleRegistration ? true : undefined}
                aria-describedby={
                  errors?.vehicleRegistration ? "sign-up-vehicle-registration-error" : undefined
                }
              />
            </Field>
          </div>

          <div hidden={step !== SERVICE} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label={t("auth.serviceRegion")}
                htmlFor="sign-up-service-region"
                error={errors?.region}
              >
                <Input
                  id="sign-up-service-region"
                  name="region"
                  defaultValue={values.region}
                  required={onStep("region")}
                  aria-invalid={errors?.region ? true : undefined}
                  aria-describedby={errors?.region ? "sign-up-service-region-error" : undefined}
                />
              </Field>

              <Field
                label={t("auth.serviceDistrict")}
                htmlFor="sign-up-service-district"
                error={errors?.district}
              >
                <Input
                  id="sign-up-service-district"
                  name="district"
                  defaultValue={values.district}
                  required={onStep("district")}
                  aria-invalid={errors?.district ? true : undefined}
                  aria-describedby={errors?.district ? "sign-up-service-district-error" : undefined}
                />
              </Field>
            </div>

            <Field
              label={t("auth.availabilityPreference")}
              htmlFor="sign-up-availability-preference"
              hint={t("common.optional")}
              error={errors?.availabilityPreference}
            >
              <Select
                id="sign-up-availability-preference"
                name="availabilityPreference"
                defaultValue={values.availabilityPreference}
                aria-invalid={errors?.availabilityPreference ? true : undefined}
                aria-describedby={
                  errors?.availabilityPreference
                    ? "sign-up-availability-preference-error"
                    : undefined
                }
              >
                <option value="">{t("auth.availabilityAny")}</option>
                <option value="WEEKDAYS">{t("auth.availabilityWeekdays")}</option>
                <option value="WEEKENDS">{t("auth.availabilityWeekends")}</option>
                <option value="EVENINGS">{t("auth.availabilityEvenings")}</option>
              </Select>
            </Field>

            <Field
              label={t("auth.courierServiceAreas")}
              htmlFor="sign-up-service-areas"
              hint={t("auth.courierServiceAreasHint")}
              error={errors?.serviceAreas}
            >
              <Textarea
                id="sign-up-service-areas"
                name="serviceAreas"
                rows={3}
                defaultValue={values.serviceAreas}
                aria-invalid={errors?.serviceAreas ? true : undefined}
                aria-describedby={errors?.serviceAreas ? "sign-up-service-areas-error" : undefined}
              />
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label={t("auth.emergencyContactName")}
                htmlFor="sign-up-emergency-name"
                hint={t("common.optional")}
                error={errors?.emergencyContactName}
              >
                <Input
                  id="sign-up-emergency-name"
                  name="emergencyContactName"
                  defaultValue={values.emergencyContactName}
                  aria-invalid={errors?.emergencyContactName ? true : undefined}
                  aria-describedby={
                    errors?.emergencyContactName ? "sign-up-emergency-name-error" : undefined
                  }
                />
              </Field>

              <Field
                label={t("auth.emergencyContactPhone")}
                htmlFor="sign-up-emergency-phone"
                hint={t("common.optional")}
                error={errors?.emergencyContactPhone}
              >
                <Input
                  id="sign-up-emergency-phone"
                  name="emergencyContactPhone"
                  inputMode="tel"
                  defaultValue={values.emergencyContactPhone}
                  aria-invalid={errors?.emergencyContactPhone ? true : undefined}
                  aria-describedby={
                    errors?.emergencyContactPhone ? "sign-up-emergency-phone-error" : undefined
                  }
                />
              </Field>
            </div>

            <Field
              label={t("auth.courierExperienceNote")}
              htmlFor="sign-up-experience-note"
              hint={t("common.optional")}
              error={errors?.experienceNote}
            >
              <Textarea
                id="sign-up-experience-note"
                name="experienceNote"
                defaultValue={values.experienceNote}
                aria-invalid={errors?.experienceNote ? true : undefined}
                aria-describedby={
                  errors?.experienceNote ? "sign-up-experience-note-error" : undefined
                }
              />
            </Field>
          </div>
        </>
      ) : null}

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

      {/* Step 1 advances by choosing, so it carries no navigation row. */}
      {step !== ROLE ? (
        <div className="flex flex-wrap items-center gap-3">
          {stepIndex > 0 ? (
            <button
              type="button"
              onClick={() => goToStep(stepIndex - 1)}
              className="rounded-lg border border-border px-4 py-2 text-sm hover:bg-surface-muted"
            >
              {t("common.back")}
            </button>
          ) : null}

          {step === REVIEW ? (
            <SubmitButton
              pendingLabel={
                isCourier ? t("auth.uploadingAndCreatingAccount") : t("auth.creatingAccount")
              }
            >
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
