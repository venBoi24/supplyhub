"use client";

import { Wifi, WifiOff } from "lucide-react";
import { useActionState } from "react";

import { FormMessage } from "@/components/ui/form-message";
import { setAvailabilityAction } from "@/features/delivery/actions";
import { initialFormState } from "@/features/identity/form-state";
import { useT } from "@/i18n/client";
import { cn } from "@/lib/utils/cn";

type Availability = "OFFLINE" | "ONLINE" | "ON_DELIVERY";

/**
 * The courier's online/offline control. It posts the same `setAvailabilityAction` the old dashboard
 * used — no browser-side state decides availability, and nothing flips itself online on load.
 */
export function CourierAvailabilityToggle({ current }: { current: Availability }) {
  const t = useT();
  const [state, action, pending] = useActionState(setAvailabilityAction, initialFormState);
  const online = current === "ONLINE";
  const busy = current === "ON_DELIVERY";

  return (
    <div className="space-y-2.5">
      <form action={action} className="space-y-2.5">
        <div
          role="group"
          aria-label={t("delivery.common.availability")}
          className="grid grid-cols-2 gap-1.5 rounded-xl border border-border/70 bg-surface-sunken/70 p-1.5"
        >
          <button
            type="submit"
            name="availability"
            value="ONLINE"
            disabled={pending}
            aria-pressed={online}
            className={cn(
              "flex min-h-11 items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold transition-all duration-200 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60",
              online
                ? "bg-success/15 text-success shadow-[inset_0_0_0_1px_rgb(52_211_153/0.45)]"
                : "text-muted-foreground hover:bg-surface-muted hover:text-foreground",
            )}
          >
            <Wifi className="size-4" aria-hidden="true" />
            {t("delivery.statuses.availability.ONLINE")}
          </button>
          <button
            type="submit"
            name="availability"
            value="OFFLINE"
            disabled={pending}
            aria-pressed={current === "OFFLINE"}
            className={cn(
              "flex min-h-11 items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold transition-all duration-200 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60",
              current === "OFFLINE"
                ? "bg-surface text-foreground shadow-[inset_0_0_0_1px_rgb(148_163_255/0.25)]"
                : "text-muted-foreground hover:bg-surface-muted hover:text-foreground",
            )}
          >
            <WifiOff className="size-4" aria-hidden="true" />
            {t("delivery.statuses.availability.OFFLINE")}
          </button>
        </div>
        {busy ? (
          <p className="rounded-lg border border-warning/25 bg-warning/10 px-3 py-2 text-xs leading-5 text-warning">
            {t("delivery.courierApp.home.availabilityHintBusy")}
          </p>
        ) : (
          <p className="text-xs leading-5 text-muted-foreground">
            {online
              ? t("delivery.courierApp.home.availabilityHintOnline")
              : t("delivery.courierApp.home.availabilityHintOffline")}
          </p>
        )}
        {pending ? (
          <p className="text-xs text-muted-foreground" role="status">
            {t("delivery.common.saving")}
          </p>
        ) : null}
        <FormMessage state={state} />
      </form>
    </div>
  );
}
