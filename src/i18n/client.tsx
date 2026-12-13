"use client";

import { useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";

import { createRealmContext } from "@/lib/react/realm-context";

import {
  DEFAULT_LOCALE,
  isLocale,
  LOCALE_COOKIE,
  LOCALE_META,
  localeDir,
  type Locale,
  type LocaleMeta,
} from "./config";
import {
  fallbackDictionary,
  loadDictionary,
  translatorFor,
  type Messages,
  type Translator,
} from "./dictionary";
import {
  formatCurrency as fmtCurrency,
  formatDate as fmtDate,
  formatNumber as fmtNumber,
  formatTime as fmtTime,
} from "./formatters";

const STORAGE_KEY = "supplyhub_locale";

export interface I18nContextValue {
  locale: Locale;
  dir: "ltr" | "rtl";
  locales: LocaleMeta[];
  t: Translator;
  setLocale: (locale: Locale) => void;
  formatDate: (value: Date | number | string, options?: Intl.DateTimeFormatOptions) => string;
  formatTime: (value: Date | number | string, options?: Intl.DateTimeFormatOptions) => string;
  formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string;
  formatCurrency: (cents: number, currency?: string) => string;
}

/**
 * A realm-stable context, not a bare `createContext()` call. Turbopack dev ships this module inside
 * per-route chunks and re-evaluates it on every edit, and a single server process was measured
 * holding four live copies of it in one realm. Each copy minting its own context means the provider
 * renders through one and `MobileNav` reads through another, `useContext` answers `null`, and the
 * server render fails with "useI18n must be used within <I18nProvider>" — recoverable, but the
 * header then loses its SSR. One registry entry per name keeps every copy in agreement.
 *
 * Exported so a test can assert the identity survives a duplicated module instance.
 */
export const I18nContext = createRealmContext<I18nContextValue>("supplyhub.i18n.context");

function readCookieLocale(): Locale | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${LOCALE_COOKIE}=([^;]+)`));
  const value = match?.[1];
  return isLocale(value) ? value : null;
}

function readStoredLocale(): Locale | null {
  if (typeof window === "undefined") return null;
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    return isLocale(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * The attributes the locale preference is stored with. `Secure` is decided from the live scheme rather
 * than from a build flag because this string is written by the browser: a `Secure` cookie sent over
 * plain HTTP is dropped outright, so an unconditional attribute would silently break language
 * persistence on a local `http://localhost` preview.
 */
export function localeCookie(locale: Locale, protocol: string): string {
  const secure = protocol === "https:" ? "; secure" : "";
  return `${LOCALE_COOKIE}=${locale}; path=/; max-age=31536000; samesite=lax${secure}`;
}

function persistLocale(locale: Locale) {
  if (typeof document !== "undefined") {
    document.cookie = localeCookie(locale, window.location.protocol);
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    /* storage unavailable (private mode) — cookie still carries the preference */
  }
}

function applyDocumentLocale(locale: Locale) {
  if (typeof document === "undefined") return;
  // Attribute writes, never a <head> script: the root layout already renders the same
  // lang/dir from the same cookie, so this only has to follow an explicit switch.
  document.documentElement.setAttribute("lang", locale);
  document.documentElement.setAttribute("dir", localeDir(locale));
}

export function I18nProvider({
  initialLocale = DEFAULT_LOCALE,
  initialMessages,
  children,
}: {
  initialLocale?: Locale;
  /**
   * The dictionary the server just rendered with. Omitted for the default locale, whose
   * messages are already in the client bundle as the fallback.
   */
  initialMessages?: Messages;
  children: ReactNode;
}) {
  const router = useRouter();
  // Seeded from the server render, so the first client render produces exactly the text
  // that is already in the HTML. A locale the server chose must never be re-learned here.
  const [locale, setLocaleState] = useState<Locale>(initialLocale);
  const [dict, setDict] = useState<Messages>(initialMessages ?? fallbackDictionary);
  const [syncedLocale, setSyncedLocale] = useState<Locale>(initialLocale);

  if (syncedLocale !== initialLocale) {
    // A `router.refresh()` after a language switch re-renders this server parent with the
    // new locale. Adopt it during the same render instead of an effect, so nothing paints
    // in the old language first.
    setSyncedLocale(initialLocale);
    setLocaleState(initialLocale);
    setDict(initialMessages ?? fallbackDictionary);
  }

  const loadAndSet = useCallback((next: Locale) => {
    setLocaleState(next);
    applyDocumentLocale(next);
    void loadDictionary(next).then(setDict);
  }, []);

  const setLocale = useCallback(
    (next: Locale) => {
      if (!isLocale(next)) return;
      persistLocale(next);
      loadAndSet(next);
      // Re-render Server Components (chrome, headings) with the new cookie so the
      // whole interface switches without a manual page refresh.
      router.refresh();
    },
    [loadAndSet, router],
  );

  // Two client-only sources the server can never see, handled in one subscription:
  // another tab changing the preference, and a cookie that is gone (blocked or cleared)
  // while localStorage still remembers the choice. Both arrive after paint, so the
  // update happens in the callback rather than in the effect body.
  useEffect(() => {
    const reconcileStored = () => {
      if (readCookieLocale()) return;
      const stored = readStoredLocale();
      if (stored && stored !== initialLocale) loadAndSet(stored);
    };

    const onStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY) return;
      if (isLocale(event.newValue)) loadAndSet(event.newValue);
    };

    const timer = window.setTimeout(reconcileStored, 0);
    window.addEventListener("storage", onStorage);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("storage", onStorage);
    };
  }, [initialLocale, loadAndSet]);

  useEffect(() => {
    applyDocumentLocale(locale);
  }, [locale]);

  const value = useMemo<I18nContextValue>(() => {
    const t = translatorFor(locale, dict);
    return {
      locale,
      dir: localeDir(locale),
      locales: Object.values(LOCALE_META),
      t,
      setLocale,
      formatDate: (v, o) => fmtDate(v, locale, o),
      formatTime: (v, o) => fmtTime(v, locale, o),
      formatNumber: (v, o) => fmtNumber(v, locale, o),
      formatCurrency: (cents, currency = "TZS") => fmtCurrency(cents, currency, locale),
    };
  }, [locale, dict, setLocale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used within <I18nProvider>");
  return ctx;
}

export function useT(): Translator {
  return useI18n().t;
}
