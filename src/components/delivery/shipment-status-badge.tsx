import type { ShipmentStatus } from "@/generated/prisma/enums";
import { Badge } from "@/components/ui/badge";
import { SHIPMENT_STATUS_LABEL_KEYS, SHIPMENT_STATUS_TONES } from "@/features/delivery/status";
import type { Translator } from "@/i18n/dictionary";

export function ShipmentStatusBadge({
  status,
  t,
  className,
}: {
  status: ShipmentStatus;
  t: Translator;
  className?: string;
}) {
  return (
    <Badge tone={SHIPMENT_STATUS_TONES[status]} className={className}>
      {t(SHIPMENT_STATUS_LABEL_KEYS[status])}
    </Badge>
  );
}
