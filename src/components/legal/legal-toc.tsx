import { getServerI18n } from "@/i18n/server";

/**
 * In-page contents. Plain anchors, no scroll scripting: `html { scroll-padding-top }` already keeps a
 * heading clear of the sticky header, and a legal reader needs the links to work before JavaScript.
 */
export async function LegalToc({
  hasDefinitions,
  sections,
}: {
  hasDefinitions: boolean;
  sections: readonly { id: string; number: number; title: string }[];
}) {
  const { t } = await getServerI18n();

  return (
    <nav
      data-legal-toc
      aria-label={t("legal.contents")}
      className="h-fit rounded-xl border border-border bg-surface p-5 lg:sticky lg:top-28"
    >
      <p className="eyebrow text-muted-foreground">{t("legal.contents")}</p>
      <ol className="mt-3 space-y-2 text-sm leading-6">
        {hasDefinitions ? (
          <li>
            <a
              href="#definitions"
              className="rounded text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {t("legal.definitions")}
            </a>
          </li>
        ) : null}
        {sections.map((section) => (
          <li key={section.id}>
            <a
              href={`#${section.id}`}
              className="rounded text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <span className="me-1.5 font-mono text-[0.75rem] tabular-nums">
                {section.number}.
              </span>
              {section.title}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}
