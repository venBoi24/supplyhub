import Link from "next/link";
import { Fragment } from "react";

import { getServerI18n } from "@/i18n/server";

export type AuthMode = "sign-in" | "sign-up";

export interface AuthModeToggleProps {
  /** The mode whose page is currently rendered; its button gets the active state. */
  active: AuthMode;
  className?: string;
}

const MODES = [
  { mode: "sign-in", href: "/sign-in", labelKey: "auth.signInTitle" },
  { mode: "sign-up", href: "/sign-up", labelKey: "auth.createAnAccount" },
] as const satisfies {
  mode: AuthMode;
  href: string;
  labelKey: string;
}[];

/**
 * Adjacent Sign in / Create account entry buttons split by a straight vertical
 * rule. Rendered on both auth screens so nobody has to hunt for the other half
 * of the flow; `aria-current` marks where you already are.
 */
export async function AuthModeToggle({ active, className }: AuthModeToggleProps) {
  const { t } = await getServerI18n();

  return (
    <nav
      aria-label={t("auth.entryNavLabel")}
      className={[
        "flex items-stretch overflow-hidden rounded-xl border border-border bg-surface",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {MODES.map((entry, index) => {
        const isActive = entry.mode === active;

        return (
          <Fragment key={entry.mode}>
            {index > 0 ? (
              <span aria-hidden="true" className="w-px shrink-0 self-stretch bg-border" />
            ) : null}
            <Link
              href={entry.href}
              aria-current={isActive ? "page" : undefined}
              className={[
                "flex min-h-11 flex-1 items-center justify-center px-4 text-center text-sm font-medium transition-colors",
                "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset",
                isActive
                  ? "bg-accent-soft text-accent"
                  : "text-muted-foreground hover:bg-surface-muted hover:text-foreground",
              ].join(" ")}
            >
              {t(entry.labelKey)}
            </Link>
          </Fragment>
        );
      })}
    </nav>
  );
}
