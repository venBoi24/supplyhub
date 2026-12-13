import { getServerI18n } from "@/i18n/server";

/**
 * A decision the approved framework leaves open. It is rendered as a visible gap rather than filled
 * with a plausible number, address or period, because a draft that reads as finished is exactly what
 * a reviewer must not sign.
 */
export async function LegalPendingNote({ items }: { items: readonly string[] }) {
  const { t } = await getServerI18n();

  return (
    <aside className="mt-5 rounded-lg border border-clay/30 bg-clay-soft px-4 py-3.5">
      <p className="eyebrow text-clay">{t("legal.pendingTitle")}</p>
      <ul className="mt-2 space-y-2">
        {items.map((item) => (
          <li key={item} className="flex gap-2.5 text-[0.8125rem] leading-6 text-clay">
            <span aria-hidden="true" className="font-mono leading-6">
              —
            </span>
            <span>{item}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2.5 text-xs leading-5 text-clay/85">{t("legal.pendingNote")}</p>
    </aside>
  );
}
