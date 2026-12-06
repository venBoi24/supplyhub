import "server-only";

import { cookies, headers } from "next/headers";

import {
  DEFAULT_LOCALE,
  isLocale,
  LOCALE_COOKIE,
  localeDir,
  matchAcceptLanguage,
  type Locale,
} from "./config";
import { loadDictionary, translatorFor, type Translator } from "./dictionary";
import {
  formatCurrency as fmtCurrency,
  formatDate as fmtDate,
  formatNumber as fmtNumber,
  formatTime as fmtTime,
} from "./formatters";

/**
 * The one locale every render — root layout, Server Components and the client provider —
 * agrees on, so translated text never differs between HTML and hydration.
 *
 * Resolution order: the first-party cookie, then `Accept-Language` for a visitor who has
 * not chosen yet, then the default. This is a request-time API, which is why the root
 * layout declares `instant = false`: an accurate `<html lang>`/`dir` cannot come from a
 * prerendered shell.
 */
export async function getServerLocale(): Promise<Locale> {
  const value = (await cookies()).get(LOCALE_COOKIE)?.value;
  if (isLocale(value)) return value;

  return matchAcceptLanguage((await headers()).get("accept-language")) ?? DEFAULT_LOCALE;
}

export interface ServerI18n {
  locale: Locale;
  dir: "ltr" | "rtl";
  t: Translator;
  formatDate: (value: Date | number | string, options?: Intl.DateTimeFormatOptions) => string;
  formatTime: (value: Date | number | string, options?: Intl.DateTimeFormatOptions) => string;
  formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string;
  formatCurrency: (cents: number, currency?: string) => string;
}

export async function getServerI18n(): Promise<ServerI18n> {
  const locale = await getServerLocale();
  const dict = await loadDictionary(locale);
  const t = translatorFor(locale, dict);
  return {
    locale,
    dir: localeDir(locale),
    t,
    formatDate: (value, options) => fmtDate(value, locale, options),
    formatTime: (value, options) => fmtTime(value, locale, options),
    formatNumber: (value, options) => fmtNumber(value, locale, options),
    formatCurrency: (cents, currency = "TZS") => fmtCurrency(cents, currency, locale),
  };
}
