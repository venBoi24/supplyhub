import type { ShipmentStatus } from "@/generated/prisma/enums";
import { SHIPMENT_STATUS_LABEL_KEYS, SHIPMENT_STATUS_TONES } from "@/features/delivery/status";
import type { Translator } from "@/i18n/dictionary";
import { cn } from "@/lib/utils/cn";

export interface TimelineEvent {
  id: string;
  fromStatus: ShipmentStatus | null;
  toStatus: ShipmentStatus;
  note: string | null;
  createdAt: Date;
}

const dotTone: Record<string, string> = {
  success: "bg-success",
  danger: "bg-danger",
  clay: "bg-clay",
  accent: "bg-accent",
  neutral: "bg-muted-foreground",
};

export function ShipmentTimeline({
  events,
  t,
  formatDate,
  emptyLabel,
}: {
  events: readonly TimelineEvent[];
  t: Translator;
  formatDate: (value: Date | number | string) => string;
  emptyLabel: string;
}) {
  if (events.length === 0) {
    return <p className="text-sm text-muted-foreground">{emptyLabel}</p>;
  }

  return (
    <ol className="relative space-y-4 border-l border-border pl-5">
      {events.map((event) => {
        const tone = SHIPMENT_STATUS_TONES[event.toStatus];
        return (
          <li key={event.id} className="relative">
            <span
              aria-hidden="true"
              className={cn(
                "absolute top-1.5 -left-[1.4375rem] size-2.5 rounded-full ring-4 ring-surface",
                dotTone[tone] ?? dotTone.neutral,
              )}
            />
            <p className="text-sm font-medium">{t(SHIPMENT_STATUS_LABEL_KEYS[event.toStatus])}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">{formatDate(event.createdAt)}</p>
            {event.note ? (
              <p className="mt-1 text-xs leading-5 text-muted-foreground">{event.note}</p>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
