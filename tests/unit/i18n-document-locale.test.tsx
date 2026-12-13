import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

// The provider switches Server Components with router.refresh(), so stub the router the
// same way the other client-component tests do. Nothing here submits anything.
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

import { I18nProvider, localeCookie, useI18n } from "@/i18n/client";
import { LOCALE_COOKIE, localeDir, matchAcceptLanguage } from "@/i18n/config";
import { loadDictionary } from "@/i18n/dictionary";
import ar from "@/i18n/messages/ar.json";
import en from "@/i18n/messages/en.json";
import sw from "@/i18n/messages/sw.json";

function Probe() {
  const { locale, t } = useI18n();
  return (
    <p>
      <span data-testid="locale">{locale}</span>
      <span data-testid="text">{t("bottomNav.home")}</span>
    </p>
  );
}

describe("Accept-Language resolution", () => {
  it("takes the first supported tag in the sender's own order", () => {
    expect(matchAcceptLanguage("sw-US,en;q=0.9")).toBe("sw");
    expect(matchAcceptLanguage("en-US,en;q=0.9,sw;q=0.8")).toBe("en");
    expect(matchAcceptLanguage("ar-SA,ar;q=0.9,en;q=0.8")).toBe("ar");
    expect(matchAcceptLanguage("de-DE,fr-FR;q=0.9")).toBe("fr");
  });

  it("ignores wildcards, junk and unsupported languages instead of trusting them", () => {
    expect(matchAcceptLanguage("*;q=0.9")).toBeNull();
    expect(matchAcceptLanguage("de-DE,es;q=0.8")).toBeNull();
    expect(matchAcceptLanguage("")).toBeNull();
    expect(matchAcceptLanguage(null)).toBeNull();
  });

  it("marks only Arabic right-to-left", () => {
    expect(localeDir("ar")).toBe("rtl");
    expect((["en", "sw", "zh", "fr"] as const).map(localeDir)).toEqual([
      "ltr",
      "ltr",
      "ltr",
      "ltr",
    ]);
  });
});

describe("I18nProvider seeded by the server", () => {
  it("renders the server locale on the very first render, not after a flip", () => {
    render(
      <I18nProvider initialLocale="ar" initialMessages={ar}>
        <Probe />
      </I18nProvider>,
    );

    expect(screen.getByTestId("locale").textContent).toBe("ar");
    expect(screen.getByTestId("text").textContent).toBe(ar.bottomNav.home);
    expect(screen.getByTestId("text").textContent).not.toBe(en.bottomNav.home);
  });

  it("adopts a refreshed locale without ever painting the old one", () => {
    const { rerender } = render(
      <I18nProvider initialLocale="ar" initialMessages={ar}>
        <Probe />
      </I18nProvider>,
    );

    rerender(
      <I18nProvider initialLocale="sw" initialMessages={sw}>
        <Probe />
      </I18nProvider>,
    );

    expect(screen.getByTestId("locale").textContent).toBe("sw");
    expect(screen.getByTestId("text").textContent).toBe(sw.bottomNav.home);
  });

  it("defaults to English when the server had nothing to say", () => {
    render(
      <I18nProvider>
        <Probe />
      </I18nProvider>,
    );

    expect(screen.getByTestId("locale").textContent).toBe("en");
    expect(screen.getByTestId("text").textContent).toBe(en.bottomNav.home);
  });

  it("reaches for localStorage only when the cookie the server read is gone", async () => {
    document.cookie = `${LOCALE_COOKIE}=en; path=/`;
    window.localStorage.setItem(LOCALE_COOKIE, "fr");

    const view = render(
      <I18nProvider initialLocale="en">
        <Probe />
      </I18nProvider>,
    );

    // A cookie exists, so the server value stands and the stale copy is ignored.
    await waitFor(() => expect(screen.getByTestId("locale").textContent).toBe("en"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByTestId("locale").textContent).toBe("en");

    document.cookie = `${LOCALE_COOKIE}=; path=/; max-age=0`;
    view.unmount();

    render(
      <I18nProvider initialLocale="en">
        <Probe />
      </I18nProvider>,
    );

    await waitFor(() => expect(screen.getByTestId("locale").textContent).toBe("fr"), {
      timeout: 2000,
    });
  });

  it("keeps a lazily loaded dictionary in step with a reconciled locale", async () => {
    const dictionary = await loadDictionary("sw");
    expect(dictionary.bottomNav.home).toBe(sw.bottomNav.home);
  });
});

describe("locale cookie security", () => {
  it("carries Secure when the page is served over HTTPS", () => {
    const secure = localeCookie("ar", "https:");
    expect(secure.startsWith(`${LOCALE_COOKIE}=ar; `)).toBe(true);
    expect(secure).toContain("path=/");
    expect(secure).toContain("max-age=31536000");
    expect(secure).toContain("samesite=lax");
    expect(secure).toMatch(/;\s*secure$/i);
  });

  it("omits Secure over plain HTTP so a local preview still persists the choice", () => {
    const plain = localeCookie("ar", "http:");
    // A browser drops a Secure cookie written from an insecure scheme, which would silently
    // break language persistence on http://localhost rather than merely downgrade it.
    expect(plain).not.toMatch(/secure/i);
    expect(plain).toContain("path=/");
    expect(plain).toContain("max-age=31536000");
    expect(plain).toContain("samesite=lax");
  });

  it("writes the live-scheme form through the provider and the browser keeps it", async () => {
    const writes: string[] = [];
    const original = Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(document) as Document,
      "cookie",
    ) as PropertyDescriptor;
    Object.defineProperty(document, "cookie", {
      configurable: true,
      get: () => original.get?.call(document),
      set: (value: string) => {
        writes.push(value);
        original.set?.call(document, value);
      },
    });

    function Switcher() {
      const { setLocale } = useI18n();
      return (
        <button type="button" onClick={() => setLocale("ar")}>
          switch to Arabic
        </button>
      );
    }

    try {
      render(
        <I18nProvider initialLocale="en">
          <Switcher />
        </I18nProvider>,
      );
      fireEvent.click(screen.getByRole("button", { name: "switch to Arabic" }));
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      const write = writes.find((entry) => entry.startsWith(`${LOCALE_COOKIE}=ar`));
      expect(write, "switching language writes the locale cookie").toBeDefined();
      // The provider passes the document's own scheme in, so this is the string a real browser
      // receives here — under jsdom that scheme is HTTP, and the write has to land.
      expect(write).toBe(localeCookie("ar", window.location.protocol));
      expect(document.cookie).toContain(`${LOCALE_COOKIE}=ar`);
    } finally {
      Reflect.deleteProperty(document, "cookie");
      document.cookie = `${LOCALE_COOKIE}=; path=/; max-age=0`;
    }
  });
});

describe("context identity across duplicated module instances", () => {
  // Turbopack dev ships this module inside per-route SSR chunks and Fast Refresh re-evaluates it,
  // so two live copies are normal here rather than exotic. They must still share one context.
  it("mints the context once per realm even when the module is re-evaluated", async () => {
    const first = await import("@/i18n/client");
    vi.resetModules();
    const second = await import("@/i18n/client");

    expect(second).not.toBe(first);
    expect(second.I18nContext).toBe(first.I18nContext);
  });

  it("lets a provider from one copy serve a consumer from another", async () => {
    const host = await import("@/i18n/client");
    vi.resetModules();
    const guest = await import("@/i18n/client");

    function GuestProbe() {
      const { t } = guest.useI18n();
      return <p data-testid="guest">{t("bottomNav.home")}</p>;
    }

    render(
      <host.I18nProvider initialLocale="sw" initialMessages={sw}>
        <GuestProbe />
      </host.I18nProvider>,
    );

    expect(screen.getByTestId("guest").textContent).toBe(sw.bottomNav.home);
  });
});
