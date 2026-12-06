"use client";

import { useActionState, useCallback, useEffect, useRef, useState } from "react";

import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Textarea } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { Input } from "@/components/ui/input";
import {
  LocationPickerMap,
  type LocationPickerValue,
} from "@/components/vendor/location-picker-map";
import { saveShopStepAction } from "@/features/vendors/onboarding-actions";
import { SHOP_STEP_LIMITS } from "@/features/vendors/onboarding";
import { DraftSaveIndicator, useOnboardingDraft } from "@/features/vendors/draft-autosave";
import { initialFormState } from "@/features/identity/form-state";
import { useT } from "@/i18n/client";

/**
 * Onboarding step three: how the shop appears to buyers. This is the only place
 * `vendors.name` and `vendors.slug` are edited, which is why the company step now writes
 * `vendors.companyName` instead.
 *
 * Typing auto-saves a draft, `Continue` completes the step. The handle is the one field a draft
 * never carries: it is unique and it is part of a live URL, so it is claimed by the validated
 * submit rather than by whatever is in the box half-way through a keystroke.
 */
export function ShopDetailsForm({
  defaults,
}: {
  defaults: {
    shopName: string;
    slug: string;
    phone: string;
    description: string;
    address: string;
    latitude: string;
    longitude: string;
  };
}) {
  const t = useT();
  const [state, action] = useActionState(saveShopStepAction, initialFormState);
  const errors = state.fieldErrors;
  const formRef = useRef<HTMLFormElement | null>(null);
  const [location, setLocation] = useState<LocationPickerValue>({
    latitude: defaults.latitude ? Number(defaults.latitude) : null,
    longitude: defaults.longitude ? Number(defaults.longitude) : null,
    address: defaults.address,
  });
  const [slug, setSlug] = useState(defaults.slug);

  const collect = useCallback(() => {
    const form = formRef.current;
    if (!form) return {};
    const data = new FormData(form);

    return {
      shopName: String(data.get("shopName") ?? ""),
      shopPhone: String(data.get("shopPhone") ?? ""),
      shopDescription: String(data.get("shopDescription") ?? ""),
      // The map writes its three values into hidden inputs, so the form is the one place both the
      // submit and the draft read them from.
      address: String(data.get("address") ?? ""),
      latitude: String(data.get("latitude") ?? ""),
      longitude: String(data.get("longitude") ?? ""),
    };
  }, []);

  const draft = useOnboardingDraft("shop", collect);

  // Dropping a pin changes React state, not an input event, so the draft needs telling. The first
  // run is the server's own value arriving, and re-saving what was just read is not a change.
  const located = `${location.latitude ?? ""}:${location.longitude ?? ""}:${location.address}`;
  const settled = useRef(located);
  const markDirty = draft.markDirty;
  useEffect(() => {
    if (settled.current === located) return;
    settled.current = located;
    markDirty();
  }, [located, markDirty]);

  const shopNameError = errors?.shopName ?? draft.fieldErrors.shopName;
  const shopPhoneError = errors?.shopPhone ?? draft.fieldErrors.shopPhone;
  const shopDescriptionError = errors?.shopDescription ?? draft.fieldErrors.shopDescription;
  const coordinateError = errors?.latitude ?? draft.fieldErrors.latitude;

  return (
    <form
      ref={formRef}
      action={action}
      onInput={draft.markDirty}
      onChange={draft.markDirty}
      onSubmit={draft.flush}
      className="space-y-5"
    >
      <FormMessage state={state} />
      <input type="hidden" name="latitude" value={location.latitude ?? ""} />
      <input type="hidden" name="longitude" value={location.longitude ?? ""} />
      <input type="hidden" name="address" value={location.address} />
      <Field label={t("studio.shopName")} htmlFor="shopName" error={shopNameError}>
        <Input
          id="shopName"
          name="shopName"
          defaultValue={defaults.shopName}
          required
          minLength={SHOP_STEP_LIMITS.shopName.min}
          maxLength={SHOP_STEP_LIMITS.shopName.max}
          aria-invalid={shopNameError ? true : undefined}
          aria-describedby={shopNameError ? "shopName-error" : undefined}
        />
      </Field>
      <Field
        label={t("studio.onboarding.shopHandle")}
        htmlFor="shopSlug"
        hint={t("studio.onboarding.shopHandleHint")}
        error={errors?.shopSlug}
      >
        <Input
          id="shopSlug"
          name="shopSlug"
          value={slug}
          onChange={(event) => setSlug(event.target.value.toLowerCase())}
          required
          minLength={SHOP_STEP_LIMITS.shopSlug.min}
          maxLength={SHOP_STEP_LIMITS.shopSlug.max}
          inputMode="url"
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={errors?.shopSlug ? true : undefined}
          aria-describedby={errors?.shopSlug ? "shopSlug-error" : undefined}
        />
      </Field>
      {slug.trim().length >= SHOP_STEP_LIMITS.shopSlug.min ? (
        <p className="-mt-3 truncate text-xs text-muted-foreground" dir="ltr">
          {t("studio.onboarding.shopHandlePreview", { handle: slug.trim().toLowerCase() })}
        </p>
      ) : null}
      <Field
        label={t("studio.shopPhone")}
        htmlFor="shopPhone"
        hint={t("studio.shopPhoneHint")}
        error={shopPhoneError}
      >
        <Input
          id="shopPhone"
          name="shopPhone"
          defaultValue={defaults.phone}
          inputMode="tel"
          autoComplete="tel"
          maxLength={SHOP_STEP_LIMITS.shopPhone.max}
          aria-invalid={shopPhoneError ? true : undefined}
          aria-describedby={shopPhoneError ? "shopPhone-error" : undefined}
        />
      </Field>
      <Field
        label={t("studio.shopDescription")}
        htmlFor="shopDescription"
        error={shopDescriptionError}
      >
        <Textarea
          id="shopDescription"
          name="shopDescription"
          defaultValue={defaults.description}
          required
          minLength={SHOP_STEP_LIMITS.shopDescription.min}
          maxLength={SHOP_STEP_LIMITS.shopDescription.max}
          className="min-h-28"
          aria-invalid={shopDescriptionError ? true : undefined}
          aria-describedby={shopDescriptionError ? "shopDescription-error" : undefined}
        />
      </Field>
      {/* Only step two's three fields and the shop name, handle and phone are required; the pin is
          what the map adds on top, and a seller with no address can still finish the step. */}
      <Field
        label={t("studio.shopLocation")}
        htmlFor="shopLocation"
        hint={t("common.optional")}
        error={coordinateError}
      >
        <LocationPickerMap value={location} onChange={setLocation} />
      </Field>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <SubmitButton pendingLabel={t("common.saving")} className="w-auto">
          {t("studio.onboarding.continue")}
        </SubmitButton>
        <DraftSaveIndicator draft={draft} />
      </div>
    </form>
  );
}
