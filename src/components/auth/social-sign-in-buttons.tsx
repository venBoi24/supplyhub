"use client";

import { useTransition, type JSX } from "react";

import { startSocialSignInAction } from "@/features/identity/actions";
import { useT } from "@/i18n/client";
import { cn } from "@/lib/utils/cn";

/**
 * Structural copy of the server-side provider record. Declared here rather than
 * imported so nothing from the server-only auth module reaches the client bundle.
 */
export interface SocialProviderEntry {
  id: string;
  labelKey: string;
}

export interface SocialSignInButtonsProps {
  /** Enabled providers, computed on the server. An empty list renders nothing at all. */
  providers: readonly SocialProviderEntry[];
  /** Role-first sign-up hands its choice over so social accounts route correctly. */
  role?: string;
  next?: string;
  className?: string;
  /** Explains the emailed code. Useful where the visitor has not signed up yet. */
  showHint?: boolean;
}

function GoogleMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 48 48" className="size-5 shrink-0">
      <path
        fill="#FFC107"
        d="M43.6 20.5H42H24v8h11.3C33.7 32.7 29.3 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.2-.1-2.3-.4-3.5Z"
      />
      <path
        fill="#FF3D00"
        d="M6.3 14.7l6.6 4.8C14.7 15.1 18.9 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7Z"
      />
      <path
        fill="#4CAF50"
        d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.3 0-9.7-3.3-11.3-7.9l-6.5 5C9.6 39.6 16.2 44 24 44Z"
      />
      <path
        fill="#1976D2"
        d="M43.6 20.5H24v8h11.3c-.8 2.2-2.2 4.1-4.1 5.1l6.2 5.2C37.9 41.2 44 35.4 44 24c0-1.2-.1-2.3-.4-3.5Z"
      />
    </svg>
  );
}

const PROVIDER_MARKS: Record<string, () => JSX.Element> = {
  google: GoogleMark,
};

/**
 * The button is a plain button, not a submit: it lives inside the sign-up wizard's
 * form, and a nested form would be invalid HTML. The role and return path travel to
 * the server action, which stores them in a signed cookie before handing the browser
 * to the provider.
 */
function SocialProviderButton({
  provider,
  pending,
  onStart,
}: {
  provider: SocialProviderEntry;
  pending: boolean;
  onStart: (provider: SocialProviderEntry) => void;
}) {
  const t = useT();
  const Mark = PROVIDER_MARKS[provider.id] ?? GoogleMark;

  return (
    <button
      type="button"
      onClick={() => onStart(provider)}
      disabled={pending}
      aria-busy={pending || undefined}
      className={cn(
        "flex min-h-11 w-full items-center justify-center gap-3 rounded-xl border border-border bg-surface px-4",
        "text-sm font-medium text-foreground transition-colors",
        "hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none",
        "disabled:cursor-wait disabled:opacity-70",
      )}
    >
      <Mark />
      <span>{t(provider.labelKey)}</span>
    </button>
  );
}

export function SocialSignInButtons({
  providers,
  role,
  next,
  className,
  showHint = false,
}: SocialSignInButtonsProps) {
  const t = useT();
  const [isPending, startTransition] = useTransition();

  if (providers.length === 0) {
    return null;
  }

  function onStart(provider: SocialProviderEntry) {
    startTransition(() => {
      void startSocialSignInAction({ provider: provider.id, role, next });
    });
  }

  return (
    <div className={cn("space-y-4", className)}>
      <div aria-hidden="true" className="flex items-center gap-3">
        <span className="h-px flex-1 bg-border" />
        <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          {t("auth.orDivider")}
        </span>
        <span className="h-px flex-1 bg-border" />
      </div>

      <div className="space-y-3">
        {providers.map((provider) => (
          <SocialProviderButton
            key={provider.id}
            provider={provider}
            pending={isPending}
            onStart={onStart}
          />
        ))}
      </div>

      {showHint ? (
        <p className="text-xs leading-5 text-muted-foreground">{t("auth.socialCodeNote")}</p>
      ) : null}
    </div>
  );
}
