"use client";

import { useActionState, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { Input } from "@/components/ui/input";
import { DeliveryPlanner } from "./delivery-planner";
import { formatMoney } from "@/features/catalog/money";
import { placeOrderAction } from "@/features/checkout/actions";
import { quoteVendorDelivery, type DeliveryFeeRules } from "@/features/checkout/delivery-fee";
import { submittedValues, type FormState } from "@/features/identity/form-state";
import { CHECKOUT_PRESERVED_FIELDS } from "@/features/checkout/validation";
import { useT } from "@/i18n/client";

/**
 * A rejected submission echoes the coordinates it was sent, so a phone that reloaded the page is not asked to
 * share its location again before the fee on screen makes sense.
 */
function submittedPoint(values?: Record<string, string>) {
  const latitude = Number(values?.customerLatitude);
  const longitude = Number(values?.customerLongitude);

  return Number.isFinite(latitude) && Number.isFinite(longitude) ? { latitude, longitude } : null;
}

export interface CheckoutVendor {
  id: string;
  name: string;
  latitude: number | null;
  longitude: number | null;
}

export interface CheckoutFormProps {
  defaultName: string;
  defaultEmail: string;
  defaultPhone: string;
  reservationMinutes: number;
  currency: string;
  vendors: CheckoutVendor[];
  /** The server's live fee rule, so the estimate on screen is the fee the order will carry. */
  feeRules: DeliveryFeeRules;
}

/** Next's redirect and not-found signals travel as thrown objects carrying a `digest`. */
function isNextControlFlow(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    typeof (error as { digest?: unknown }).digest === "string"
  );
}

export function CheckoutForm({
  defaultName,
  defaultEmail,
  defaultPhone,
  reservationMinutes,
  currency,
  vendors,
  feeRules,
}: CheckoutFormProps) {
  const t = useT();
  const [state, formAction] = useActionState(
    async (previous: FormState, formData: FormData): Promise<FormState> => {
      try {
        return await placeOrderAction(previous, formData);
      } catch (error) {
        if (isNextControlFlow(error)) {
          throw error;
        }

        // A rejected request or a dropped connection never reaches the server action's own error
        // branch. Keep every field the buyer typed so a retry does not start from an empty form.
        return {
          status: "error",
          message: t("checkout.errors.failed"),
          values: submittedValues(formData, CHECKOUT_PRESERVED_FIELDS),
        };
      }
    },
    { status: "idle" },
  );
  const errors = state.fieldErrors ?? {};
  const kept = state.values;
  const [location, setLocation] = useState<{ latitude: number; longitude: number } | null>(() => {
    if (typeof window === "undefined") {
      return null;
    }

    try {
      const saved = window.localStorage.getItem("supplyhub.deliveryLocation");
      if (!saved) {
        return null;
      }

      const parsed = JSON.parse(saved) as { latitude: number; longitude: number };
      return Number.isFinite(parsed.latitude) && Number.isFinite(parsed.longitude) ? parsed : null;
    } catch {
      window.localStorage.removeItem("supplyhub.deliveryLocation");
      return null;
    }
  });
  const [deliveryMethod, setDeliveryMethod] = useState<"PICKUP" | "DELIVERY">(() => {
    // A rejected submission carries the method the buyer chose. Falling back to the browser's stored
    // location instead would quietly move a delivery order over to self pickup.
    if (kept?.deliveryMethod === "DELIVERY" || kept?.deliveryMethod === "PICKUP") {
      return kept.deliveryMethod;
    }

    return typeof window !== "undefined" &&
      window.localStorage.getItem("supplyhub.deliveryLocation")
      ? "DELIVERY"
      : "PICKUP";
  });
  const [locationError, setLocationError] = useState<string | null>(null);
  const [requestingLocation, setRequestingLocation] = useState(false);
  const [showDeliveryDialog, setShowDeliveryDialog] = useState(
    () => kept?.deliveryMethod === "DELIVERY",
  );

  function requestLocation() {
    if (!navigator.geolocation) {
      setLocationError(t("checkout.locationUnsupported"));
      return;
    }

    setRequestingLocation(true);
    setLocationError(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocation({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        });
        setRequestingLocation(false);
      },
      () => {
        setLocationError(t("checkout.locationDenied"));
        setRequestingLocation(false);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  }

  const coordinates = location ?? submittedPoint(kept);

  const quotes = useMemo(() => {
    if (deliveryMethod !== "DELIVERY") {
      return [];
    }

    return quoteVendorDelivery(vendors, coordinates, feeRules);
  }, [coordinates, deliveryMethod, feeRules, vendors]);

  // The point that is posted is `coordinates`, so that is the point the submit is judged on. A location
  // carried back by a rejected submission counts as much as one the browser still holds — refusing the
  // order while the fee on screen is already priced from those coordinates would ask for a share the
  // buyer already gave.
  const deliveryBlocked =
    deliveryMethod === "DELIVERY" && (!coordinates || quotes.some((quote) => !quote.available));

  const expectedFeeCents =
    quotes.length > 0 && quotes.every((quote) => quote.available)
      ? quotes.reduce((total, quote) => total + (quote.feeCents ?? 0), 0)
      : null;

  function inputProps(field: string) {
    return {
      "aria-invalid": errors[field] ? true : undefined,
      "aria-describedby": errors[field] ? `${field}-error` : undefined,
    } as const;
  }

  return (
    <form action={formAction} className="space-y-6">
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label={t("checkout.fullName")} htmlFor="recipientName" error={errors.recipientName}>
          <Input
            id="recipientName"
            name="recipientName"
            autoComplete="name"
            defaultValue={kept?.recipientName ?? defaultName}
            required
            {...inputProps("recipientName")}
          />
        </Field>
        <Field label={t("checkout.email")} htmlFor="contactEmail" error={errors.contactEmail}>
          <Input
            id="contactEmail"
            name="contactEmail"
            type="email"
            autoComplete="email"
            defaultValue={kept?.contactEmail ?? defaultEmail}
            required
            {...inputProps("contactEmail")}
          />
        </Field>
        <Field
          label={t("checkout.phoneLabel")}
          htmlFor="contactPhone"
          hint={t("common.optional")}
          error={errors.contactPhone}
          className="sm:col-span-2"
        >
          <Input
            id="contactPhone"
            name="contactPhone"
            type="tel"
            autoComplete="tel"
            defaultValue={kept?.contactPhone ?? defaultPhone}
            {...inputProps("contactPhone")}
          />
        </Field>
        <Field
          label={t("checkout.streetAddress")}
          htmlFor="addressLine1"
          error={errors.addressLine1}
          className="sm:col-span-2"
        >
          <Input
            id="addressLine1"
            name="addressLine1"
            autoComplete="address-line1"
            defaultValue={kept?.addressLine1}
            required
            {...inputProps("addressLine1")}
          />
        </Field>
        <Field
          label={t("checkout.addressLine2")}
          htmlFor="addressLine2"
          hint={t("common.optional")}
          error={errors.addressLine2}
          className="sm:col-span-2"
        >
          <Input
            id="addressLine2"
            name="addressLine2"
            autoComplete="address-line2"
            defaultValue={kept?.addressLine2}
            {...inputProps("addressLine2")}
          />
        </Field>
        <Field label={t("checkout.city")} htmlFor="city" error={errors.city}>
          <Input
            id="city"
            name="city"
            autoComplete="address-level2"
            defaultValue={kept?.city}
            required
            {...inputProps("city")}
          />
        </Field>
        <Field label={t("checkout.region")} htmlFor="region" error={errors.region}>
          <Input
            id="region"
            name="region"
            autoComplete="address-level1"
            defaultValue={kept?.region}
            required
            {...inputProps("region")}
          />
        </Field>
        <Field label={t("checkout.postalCode")} htmlFor="postalCode" error={errors.postalCode}>
          <Input
            id="postalCode"
            name="postalCode"
            autoComplete="postal-code"
            defaultValue={kept?.postalCode}
            required
            {...inputProps("postalCode")}
          />
        </Field>
        <Field
          label={t("checkout.countryCode")}
          htmlFor="countryCode"
          hint={t("checkout.countryHint")}
          error={errors.countryCode}
        >
          <Input
            id="countryCode"
            name="countryCode"
            autoComplete="country"
            maxLength={2}
            defaultValue={kept?.countryCode}
            required
            {...inputProps("countryCode")}
          />
        </Field>
      </div>

      <fieldset className="space-y-4 border-t border-border pt-6">
        {/* A form whose action returned settles back to its defaults, and React performs that reset on the
            live nodes rather than through this render. A radio held only by `checked` is therefore cleared
            by a rejected submission — the prop never changed, so nothing rewrites it — while every text
            field here survives because it carries a `defaultValue`. These two carry their own default for
            the same reason, so the method the buyer chose is the method that comes back. */}
        <legend className="eyebrow text-muted-foreground">{t("checkout.fulfillment")}</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <label
            className={`flex cursor-pointer items-start gap-3 rounded-md border p-4 transition-colors ${
              deliveryMethod === "PICKUP"
                ? "border-accent bg-accent/5"
                : "border-border hover:border-border-strong"
            }`}
          >
            <input
              type="radio"
              name="fulfillmentMethod"
              value="PICKUP"
              defaultChecked={deliveryMethod === "PICKUP"}
              onChange={() => {
                setDeliveryMethod("PICKUP");
                setShowDeliveryDialog(false);
              }}
              className="mt-1"
            />
            <span>
              <span className="block font-medium">{t("checkout.pickup")}</span>
              <span className="block text-sm text-muted-foreground">
                {t("checkout.pickupBody")}
              </span>
            </span>
          </label>
          <label
            className={`flex cursor-pointer items-start gap-3 rounded-md border p-4 transition-colors ${
              deliveryMethod === "DELIVERY"
                ? "border-accent bg-accent/5"
                : "border-border hover:border-border-strong"
            }`}
          >
            <input
              type="radio"
              name="fulfillmentMethod"
              value="DELIVERY"
              defaultChecked={deliveryMethod === "DELIVERY"}
              onChange={() => {
                setDeliveryMethod("DELIVERY");
                setShowDeliveryDialog(true);
              }}
              className="mt-1"
            />
            <span>
              <span className="block font-medium">{t("checkout.delivery")}</span>
              <span className="block text-sm text-muted-foreground">
                {t("checkout.deliveryBody")}
              </span>
            </span>
          </label>
        </div>

        <div
          aria-live="polite"
          className="rounded-md border border-accent/40 bg-accent/5 px-4 py-3 text-sm"
        >
          <span className="font-medium">{t("checkout.selectedLabel")}: </span>
          {deliveryMethod === "PICKUP" ? (
            <span>{t("checkout.selectedPickup")}</span>
          ) : expectedFeeCents !== null ? (
            <span>
              {t("checkout.selectedDelivery", {
                fee: formatMoney(expectedFeeCents, currency),
              })}
            </span>
          ) : (
            <span>{t("checkout.selectedDeliveryPending")}</span>
          )}
        </div>

        <input type="hidden" name="deliveryMethod" value={deliveryMethod} />
        {coordinates ? (
          <>
            <input type="hidden" name="customerLatitude" value={coordinates.latitude} />
            <input type="hidden" name="customerLongitude" value={coordinates.longitude} />
          </>
        ) : null}

        {deliveryMethod === "PICKUP" ? (
          <div className="space-y-3 rounded-md border border-border bg-surface-muted/40 p-4">
            <p className="text-sm font-medium">{t("checkout.pickupInstructionsTitle")}</p>
            <p className="text-sm text-muted-foreground">{t("checkout.pickupInstructionsBody")}</p>
            <ul className="space-y-2 text-sm">
              {vendors.map((vendor) => (
                <li key={vendor.id} className="flex items-baseline justify-between gap-3">
                  <span>{vendor.name}</span>
                  {vendor.latitude !== null && vendor.longitude !== null ? (
                    <a
                      href={`https://www.google.com/maps/search/?api=1&query=${vendor.latitude},${vendor.longitude}`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs font-medium text-accent underline underline-offset-4"
                    >
                      {t("checkout.viewOnMaps")}
                    </a>
                  ) : (
                    <span className="text-xs text-muted-foreground">
                      {t("checkout.locationNotListed")}
                    </span>
                  )}
                </li>
              ))}
            </ul>
            <p className="text-xs leading-5 text-muted-foreground">
              {t("checkout.pickupReadyNote")}
            </p>
          </div>
        ) : null}

        {deliveryMethod === "DELIVERY" ? (
          <div className="space-y-3 rounded-md border border-border bg-surface-muted/40 p-4">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={requestLocation}
                disabled={requestingLocation}
                className="inline-flex items-center rounded-md border border-border px-3 py-2 text-sm font-medium transition-colors hover:border-border-strong disabled:opacity-50"
              >
                {requestingLocation ? t("checkout.findingLocation") : t("checkout.useMyLocation")}
              </button>
              {coordinates ? (
                <span className="text-sm text-muted-foreground">
                  {t("checkout.locationCaptured", {
                    coordinates: `${coordinates.latitude.toFixed(5)}, ${coordinates.longitude.toFixed(5)}`,
                  })}
                </span>
              ) : null}
            </div>
            {locationError ? <p className="text-sm text-danger">{locationError}</p> : null}
            <Button type="button" variant="secondary" onClick={() => setShowDeliveryDialog(true)}>
              {t("checkout.openDeliveryMap")}
            </Button>
            {expectedFeeCents !== null ? (
              <div className="border-t border-border pt-3">
                <div className="flex items-baseline justify-between gap-3 text-sm font-medium">
                  <span>{t("checkout.expectedFee")}</span>
                  <span className="tabular-nums">{formatMoney(expectedFeeCents, currency)}</span>
                </div>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  {t("checkout.feePayDirect")}
                </p>
              </div>
            ) : null}
            {quotes.length > 0 ? (
              <div className="border-t border-border pt-3">
                <p className="eyebrow text-muted-foreground">
                  {t("checkout.deliveryAvailability")}
                </p>
                <ul className="mt-2 space-y-2 text-sm">
                  {quotes.map((quote) => (
                    <li key={quote.id} className="flex items-baseline justify-between gap-3">
                      <span>{quote.name}</span>
                      {quote.available ? (
                        <span className="tabular-nums">
                          {t("checkout.distanceAndFee", {
                            distance: quote.distanceKm.toFixed(1),
                            unit: t("checkout.kilometre"),
                            fee: formatMoney(quote.feeCents, currency),
                          })}
                        </span>
                      ) : (
                        <span className="text-danger">{t("checkout.deliveryUnavailable")}</span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {deliveryBlocked ? (
              <p className="text-sm text-danger">{t("checkout.locationRequired")}</p>
            ) : null}
            <p className="text-xs leading-5 text-muted-foreground">
              {t("checkout.deliveryPersonReveal")}
            </p>
          </div>
        ) : null}
      </fieldset>

      <FormMessage state={state} />

      <div className="border-t border-border pt-6">
        <SubmitButton pendingLabel={t("checkout.reserving")} size="lg" disabled={deliveryBlocked}>
          {t("checkout.placeOrder")}
        </SubmitButton>
        <p className="mt-3 text-xs leading-5 text-muted-foreground">
          {t("checkout.paymentNote", { minutes: reservationMinutes })}
        </p>
      </div>

      {showDeliveryDialog ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[90vh] w-full max-w-3xl overflow-auto rounded-xl border border-border bg-background p-6 shadow-xl">
            <div className="flex items-center justify-between gap-4">
              <h3 className="font-display text-xl font-medium tracking-[-0.02em]">
                {t("checkout.deliveryLocation")}
              </h3>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setShowDeliveryDialog(false)}
              >
                {t("common.close")}
              </Button>
            </div>
            <p className="mt-2 text-sm text-muted-foreground">{t("checkout.pinLocation")}</p>
            <div className="mt-6">
              <DeliveryPlanner
                vendors={vendors}
                currency={currency}
                feeRules={feeRules}
                onLocationChange={setLocation}
              />
            </div>
            {vendors.length > 0 ? (
              <div className="mt-6 rounded-xl border border-border bg-surface p-5">
                <h4 className="font-medium">{t("checkout.sellerLocations")}</h4>
                <ul className="mt-3 space-y-3 text-sm">
                  {vendors.map((vendor) => (
                    <li key={vendor.id} className="space-y-1">
                      <p className="font-medium">{vendor.name}</p>
                      {vendor.latitude !== null && vendor.longitude !== null ? (
                        <>
                          <p className="text-muted-foreground">
                            {vendor.latitude.toFixed(5)}, {vendor.longitude.toFixed(5)}
                          </p>
                          <a
                            href={`https://www.google.com/maps/search/?api=1&query=${vendor.latitude},${vendor.longitude}`}
                            target="_blank"
                            rel="noreferrer"
                            className="text-xs font-medium text-accent underline underline-offset-4"
                          >
                            {t("checkout.viewOnMaps")}
                          </a>
                        </>
                      ) : (
                        <p className="text-muted-foreground">{t("checkout.locationNotListed")}</p>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </form>
  );
}
