"use client";

import { useActionState, useState } from "react";

import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Textarea } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { updateCompanyDetailsAction } from "@/features/catalog/vendor-actions";
import { initialFormState } from "@/features/identity/form-state";
import { useT } from "@/i18n/client";

const BUSINESS_TYPES = [
  "Manufacturer",
  "Wholesaler",
  "Retailer",
  "Distributor",
  "Importer",
  "Exporter",
  "Service Provider",
  "Other",
] as const;

export function CompanyDetailsForm({
  defaultName,
  defaultBusinessType,
  defaultDescription,
  defaultAdditional,
  categories,
  selectedCategoryIds,
}: {
  defaultName: string;
  defaultBusinessType: string | null;
  defaultDescription: string | null;
  defaultAdditional: string | null;
  categories: { id: string; name: string }[];
  selectedCategoryIds: string[];
}) {
  const t = useT();
  const [state, action] = useActionState(updateCompanyDetailsAction, initialFormState);
  const [businessType, setBusinessType] = useState(defaultBusinessType ?? "");
  const [selected, setSelected] = useState<Set<string>>(new Set(selectedCategoryIds));

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <form action={action} className="space-y-6">
      <FormMessage state={state} />

      <section className="space-y-4">
        <h2 className="font-display text-lg font-medium tracking-[-0.01em]">
          {t("studio.companyInfo")}
        </h2>
        <Field label={t("studio.companyName")} htmlFor="companyName">
          <Input
            id="companyName"
            name="companyName"
            defaultValue={defaultName}
            required
            maxLength={100}
          />
        </Field>
        <Field label={t("studio.businessType")} htmlFor="businessType">
          <Select
            id="businessType"
            name="businessType"
            value={businessType}
            onChange={(e) => setBusinessType(e.target.value)}
            required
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
          <Field label={t("studio.specifyBusinessType")} htmlFor="businessTypeOther">
            <Input id="businessTypeOther" name="businessTypeOther" maxLength={80} />
          </Field>
        ) : null}
        <Field label={t("studio.businessDescription")} htmlFor="businessDescription">
          <Textarea
            id="businessDescription"
            name="businessDescription"
            defaultValue={defaultDescription ?? ""}
            required
            maxLength={2000}
            className="min-h-32"
          />
        </Field>
      </section>

      <section className="space-y-4">
        <h2 className="font-display text-lg font-medium tracking-[-0.01em]">
          {t("studio.intendedProducts")}
        </h2>
        <p className="text-sm text-muted-foreground">{t("studio.intendedProductsBody")}</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {categories.map((category) => (
            <label
              key={category.id}
              className="flex items-center gap-3 rounded-lg border border-border bg-surface p-3 text-sm"
            >
              <input
                type="checkbox"
                name="intendedCategories"
                value={category.id}
                checked={selected.has(category.id)}
                onChange={() => toggle(category.id)}
                className="size-4"
              />
              {category.name}
            </label>
          ))}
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
        >
          <Textarea
            id="additionalDetails"
            name="additionalDetails"
            defaultValue={defaultAdditional ?? ""}
            maxLength={2000}
            className="min-h-24"
          />
        </Field>
      </section>

      <SubmitButton pendingLabel={t("common.saving")} className="w-auto">
        {t("studio.saveCompanyDetails")}
      </SubmitButton>
    </form>
  );
}
