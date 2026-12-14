import { Check } from "lucide-react";

import { COURIER_STAGES, courierStage, isStageComplete } from "@/features/delivery/courier-stages";
import type { ShipmentStatus } from "@/generated/prisma/enums";
import type { Translator } from "@/i18n/dictionary";
import { cn } from "@/lib/utils/cn";

/**
 * Where the parcel actually is in the four-step handoff, read from the stored shipment status. The numbers
 * are a sequence the courier has to perform in order — collect at the seller, then deliver to the buyer —
 * so they carry information rather than decoration. A job that is already closed renders nothing; its
 * status badge says what happened.
 */
export function CourierStageTracker({
  status,
  t,
  className,
}: {
  status: ShipmentStatus;
  t: Translator;
  className?: string;
}) {
  const current = courierStage(status);
  if (!current) return null;

  return (
    <ol
      aria-label={t("delivery.courierApp.stages.aria")}
      className={cn(
        "flex flex-wrap items-center gap-x-2 gap-y-2.5 rounded-xl border border-border/60 bg-surface-sunken/40 px-3 py-2.5",
        className,
      )}
    >
      {COURIER_STAGES.map((stage, index) => {
        const done = isStageComplete(status, stage.key);
        const active = stage.key === current;
        return (
          <li
            key={stage.key}
            aria-current={active ? "step" : undefined}
            className="flex items-center gap-2"
          >
            <span
              className={cn(
                "grid size-6 shrink-0 place-items-center rounded-full border text-[0.6875rem] font-semibold tabular-nums",
                done
                  ? "border-accent/50 bg-accent/15 text-accent"
                  : active
                    ? "border-accent bg-accent text-accent-foreground"
                    : "border-border/70 text-muted-foreground",
              )}
            >
              {done ? <Check className="size-3.5" aria-hidden="true" /> : index + 1}
            </span>
            <span
              className={cn(
                "text-xs",
                active ? "font-semibold text-foreground" : "text-muted-foreground",
              )}
            >
              {t(stage.labelKey)}
            </span>
            {index < COURIER_STAGES.length - 1 ? (
              <span
                aria-hidden="true"
                className={cn("h-px w-4 sm:w-6", done ? "bg-accent/50" : "bg-border/70")}
              />
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
