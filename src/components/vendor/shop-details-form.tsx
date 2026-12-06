"use client";

import { useState } from "react";

import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Textarea } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { Input } from "@/components/ui/input";
import {
  LocationPickerMap,
  type LocationPickerValue,
} from "@/components/vendor/location-picker-map";
import { updateShopDetailsAction } from "@/features/catalog/vendor-actions";
import { initialFormState } from "@/features/identity/form-state";
import { useActionState } from "react";
import { useT } from "@/i18n/client";

export function ShopDetailsForm({
  defaults,
}: {
  defaults: {
    shopName: string;
    phone: string;
    description: string;
    address: string;
    latitude: string;
    longitude: string;
  };
}) {
  const t = useT();
  const [state, action] = useActionState(updateShopDetailsAction, initialFormState);
  const [location, setLocation] = useState<LocationPickerValue>({
    latitude: defaults.latitude ? Number(defaults.latitude) : null,
    longitude: defaults.longitude ? Number(defaults.longitude) : null,
    address: defaults.address,
  });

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
      <Field label={t("studio.shopPhone")} htmlFor="shopPhone">
        <Input id="shopPhone" name="shopPhone" defaultValue={defaults.phone} maxLength={40} />
      </Field>
      <Field label={t("studio.shopDescription")} htmlFor="shopDescription">
        <Textarea
          id="shopDescription"
          name="shopDescription"
          defaultValue={defaults.description}
          maxLength={600}
          className="min-h-24"
        />
      </Field>
      <Field label={t("studio.shopLocation")} htmlFor="shopLocation">
        <LocationPickerMap value={location} onChange={setLocation} />
      </Field>
      <SubmitButton pendingLabel={t("common.saving")} className="w-auto">
        {t("studio.saveShopDetails")}
      </SubmitButton>
    </form>
  );
}
