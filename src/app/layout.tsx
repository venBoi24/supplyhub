import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Geist, Geist_Mono } from "next/font/google";

import "./globals.css";
import { AuthSessionGuard } from "@/components/auth/auth-session-guard";
import { PwaRegistration } from "@/components/storefront/pwa-registration";
import { DEFAULT_LOCALE, localeDir } from "@/i18n/config";
import { loadDictionary } from "@/i18n/dictionary";
import { I18nProvider } from "@/i18n/client";
import { getServerLocale } from "@/i18n/server";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  display: "swap",
});

const displayFace = Bricolage_Grotesque({
  variable: "--font-display-face",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
  title: {
    default: "SupplyHub",
    template: "%s · SupplyHub",
  },
  description:
    "A premium multi-vendor marketplace connecting independent makers with discerning customers.",
  applicationName: "SupplyHub",
  openGraph: {
    type: "website",
    siteName: "SupplyHub",
    title: "SupplyHub — independent sellers, one marketplace",
    description:
      "Shop home, fashion, beauty and more from independent studios and verified sellers.",
    images: [
      {
        url: "/images/demo/hero.jpg",
        width: 1024,
        height: 1280,
        alt: "A studio still life of stoneware ceramics, folded linen, and a tan leather tote.",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "SupplyHub — independent sellers, one marketplace",
    description:
      "Shop home, fashion, beauty and more from independent studios and verified sellers.",
    images: ["/images/demo/hero.jpg"],
  },
};

export const viewport: Viewport = {
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f6f9" },
    { media: "(prefers-color-scheme: dark)", color: "#070a14" },
  ],
};

/**
 * `<html lang>` and `dir` are decided per request from the same locale the Server
 * Components below render with (`getServerLocale`), so the document never has to be
 * corrected in the browser. That makes the root layout dynamic, which in turn means no
 * route beneath it can promise an instant prerendered shell.
 */
export const instant = false;

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const locale = await getServerLocale();
  // English is already in the client bundle as the fallback dictionary; sending the whole
  // object would only double the payload for the majority of visitors.
  const messages = locale === DEFAULT_LOCALE ? undefined : await loadDictionary(locale);

  return (
    <html
      lang={locale}
      dir={localeDir(locale)}
      className={`${geistSans.variable} ${geistMono.variable} ${displayFace.variable}`}
    >
      <body>
        <I18nProvider initialLocale={locale} initialMessages={messages}>
          {children}
          {/* Inside the provider: it renders a translated install prompt via useT(). */}
          <PwaRegistration />
          <AuthSessionGuard />
        </I18nProvider>
      </body>
    </html>
  );
}
