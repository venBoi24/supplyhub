"use client";

import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { formatMoney } from "@/features/catalog/money";
import { quoteVendorDelivery, type DeliveryFeeRules } from "@/features/checkout/delivery-fee";
import { useT } from "@/i18n/client";

import type { CheckoutVendor } from "./checkout-form";

const STORAGE_KEY = "supplyhub.deliveryLocation";

export function DeliveryPlanner({
  vendors,
  currency,
  feeRules,
  onLocationChange,
}: {
  vendors: CheckoutVendor[];
  currency: string;
  /** Passed down rather than repeated here: a quote panel with its own rate is a second price list. */
  feeRules: DeliveryFeeRules;
  /**
   * Hands the order form the point this panel settled on. The panel keeps its own copy in browser storage,
   * but a pin chosen inside the dialog has to reach the form that posts it, or the buyer closes the dialog
   * with the delivery still reading as "location required".
   */
  onLocationChange?: (location: { latitude: number; longitude: number }) => void;
}) {
  const t = useT();
  const [location, setLocation] = useState<{ latitude: number; longitude: number } | null>(() => {
    if (typeof window === "undefined") {
      return null;
    }

    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (!saved) {
        return null;
      }

      const parsed = JSON.parse(saved) as { latitude: number; longitude: number };
      return Number.isFinite(parsed.latitude) && Number.isFinite(parsed.longitude) ? parsed : null;
    } catch {
      window.localStorage.removeItem(STORAGE_KEY);
      return null;
    }
  });
  const [locationError, setLocationError] = useState<string | null>(null);
  const [requesting, setRequesting] = useState(false);

  useEffect(() => {
    if (location) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(location));
      onLocationChange?.(location);
    }
  }, [location, onLocationChange]);

  function requestLocation() {
    if (!navigator.geolocation) {
      setLocationError(t("checkout.locationUnsupported"));
      return;
    }

    setRequesting(true);
    setLocationError(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocation({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        });
        setRequesting(false);
      },
      () => {
        setLocationError(t("checkout.locationDenied"));
        setRequesting(false);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  }

  const quotes = useMemo(
    () => quoteVendorDelivery(vendors, location, feeRules),
    [feeRules, location, vendors],
  );

  const totalDistance = quotes.reduce((sum, quote) => sum + (quote.distanceKm ?? 0), 0);
  const totalFee = quotes.reduce((sum, quote) => sum + (quote.feeCents ?? 0), 0);
  const mapQuery = location
    ? `${location.latitude},${location.longitude}`
    : vendors[0]?.latitude && vendors[0]?.longitude
      ? `${vendors[0].latitude},${vendors[0].longitude}`
      : "Tanzania";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" onClick={requestLocation} disabled={requesting}>
          {requesting ? t("checkout.findingLocation") : t("checkout.useMyLocation")}
        </Button>
        {location ? (
          <p className="text-sm text-muted-foreground">
            {t("checkout.pinnedLocation", {
              coordinates: `${location.latitude.toFixed(5)}, ${location.longitude.toFixed(5)}`,
            })}
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">{t("checkout.allowLocation")}</p>
        )}
      </div>

      {locationError ? <p className="text-sm text-danger">{locationError}</p> : null}

      <iframe
        key={mapQuery}
        title={t("checkout.mapTitle")}
        src={`https://maps.google.com/maps?q=${encodeURIComponent(mapQuery)}&output=embed`}
        loading="lazy"
        referrerPolicy="no-referrer-when-downgrade"
        className="h-72 w-full rounded-lg border border-border"
      />

      {quotes.length > 0 ? (
        <div className="rounded-xl border border-border bg-surface p-5">
          <h2 className="font-display text-xl font-medium tracking-[-0.02em]">
            {t("checkout.deliveryQuote")}
          </h2>
          <ul className="mt-4 space-y-3 text-sm">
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
          <div className="mt-4 flex items-baseline justify-between border-t border-border pt-4 font-medium">
            <span>{t("checkout.totalDelivery")}</span>
            <span className="tabular-nums">
              {t("checkout.distanceAndFee", {
                distance: totalDistance.toFixed(1),
                unit: t("checkout.kilometre"),
                fee: formatMoney(totalFee, currency),
              })}
            </span>
          </div>
        </div>
      ) : location ? (
        <p className="text-sm text-muted-foreground">{t("checkout.addItemForQuote")}</p>
      ) : null}

      <div className="flex flex-wrap gap-3">
        <Button asChild>
          <a href="/checkout">{t("common.continueCheckout")}</a>
        </Button>
        <Button asChild variant="secondary">
          <a href="/cart">{t("checkout.reviewCart")}</a>
        </Button>
      </div>
    </div>
  );
}
