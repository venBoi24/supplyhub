"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { useT } from "@/i18n/client";

function secondsLeft(expiresAt: string): number {
  const deadline = Date.parse(expiresAt);
  if (Number.isNaN(deadline)) return 0;
  return Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
}

/**
 * Display-only clock for a server-enforced offer window. At zero it refreshes the
 * route so the server can show what actually happened — it never grants or extends
 * anything, and `acceptAssignment` refuses a request that arrives past `expiresAt`.
 */
export function OfferCountdown({
  expiresAt,
  labelKey = "delivery.courier.offerExpiresIn",
}: {
  expiresAt: string;
  labelKey?: string;
}) {
  const t = useT();
  const router = useRouter();
  const [seconds, setSeconds] = useState<number | null>(null);

  useEffect(() => {
    let fired = false;
    const tick = () => {
      const next = secondsLeft(expiresAt);
      setSeconds(next);
      if (next === 0 && !fired) {
        fired = true;
        router.refresh();
      }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [expiresAt, router]);

  if (seconds === null) return null;

  return (
    <span className="inline-flex items-center gap-1 text-[0.6875rem] font-medium text-muted-foreground tabular-nums">
      {seconds > 0 ? t(labelKey, { seconds }) : t("delivery.courier.offerExpired")}
    </span>
  );
}
