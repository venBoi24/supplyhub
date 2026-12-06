"use client";

import { useActionState, useState } from "react";

import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Textarea } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { Input } from "@/components/ui/input";
import {
  LocationPickerMap,
  type LocationPickerValue,
} from "@/components/vendor/location-picker-map";
import { saveShopStepAction } from "@/features/vendors/onboarding-actions";
import { initialFormState } from "@/features/identity/form-state";
import { useT } from "@/i18n/client";

/**
 * Onboarding step three: how the shop appears to buyers. This is the only place
 * `vendors.name` and `vendors.slug` are edited, which is why the company step now writes
 * `vendors.companyName` instead.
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
  const [location, setLocation] = useState<LocationPickerValue>({
    latitude: defaults.latitude ? Number(defaults.latitude) : null,
    longitude: defaults.longitude ? Number(defaults.longitude) : null,
    address: defaults.address,
  });
  const [slug, setSlug] = useState(defaults.slug);

  return (
    <form action={action} className="space-y-5">
      <FormMessage state={state} />
      <input type="hidden" name="latitude" value={location.latitude ?? ""} />
      <input type="hidden" name="longitude" value={location.longitude ?? ""} />
      <input type="hidden" name="address" value={location.address} />
      <Field label={t("studio.shopName")} htmlFor="shopName">
        <Input
          id="shopName"
          name="shopName"
          defaultValue={defaults.shopName}
          required
          maxLength={100}
        />
      </Field>
      <Field
        label={t("studio.onboarding.shopHandle")}
        htmlFor="shopSlug"
        hint={t("studio.onboarding.shopHandleHint")}
      >
        <Input
          id="shopSlug"
          name="shopSlug"
          value={slug}
          onChange={(event) => setSlug(event.target.value.toLowerCase())}
          required
          minLength={3}
          maxLength={64}
          inputMode="url"
          autoCapitalize="none"
          spellCheck={false}
        />
      </Field>
      {slug.trim().length >= 3 ? (
        <p className="-mt-3 truncate text-xs text-muted-foreground" dir="ltr">
          {t("studio.onboarding.shopHandlePreview", { handle: slug.trim().toLowerCase() })}
        </p>
      ) : null}
      <Field label={t("studio.shopPhone")} htmlFor="shopPhone" hint={t("studio.shopPhoneHint")}>
        <Input
          id="shopPhone"
          name="shopPhone"
          defaultValue={defaults.phone}
          inputMode="tel"
          autoComplete="tel"
          maxLength={40}
        />
      </Field>
      <Field label={t("studio.shopDescription")} htmlFor="shopDescription">
        <Textarea
          id="shopDescription"
          name="shopDescription"
          defaultValue={defaults.description}
          required
          minLength={20}
          maxLength={1000}
          className="min-h-28"
        />
      </Field>
      <Field label={t("studio.shopLocation")} htmlFor="shopLocation">
        <LocationPickerMap value={location} onChange={setLocation} />
      </Field>
      <SubmitButton pendingLabel={t("common.saving")} className="w-auto">
        {t("studio.onboarding.continue")}
      </SubmitButton>
    </form>
  );
}
