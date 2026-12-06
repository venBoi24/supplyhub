"use client";

import { useEffect, useState } from "react";

import { useT } from "@/i18n/client";

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const isProduction = process.env.NODE_ENV === "production";
const DEV_SERVICE_WORKER_RESET_KEY = "supplyhub-dev-service-worker-reset";

async function removeDevelopmentServiceWorker(): Promise<void> {
  const registrations = await navigator.serviceWorker.getRegistrations();
  await Promise.all(registrations.map((registration) => registration.unregister()));

  if ("caches" in window) {
    const cacheNames = await caches.keys();
    await Promise.all(
      cacheNames
        .filter((cacheName) => cacheName.startsWith("supplyhub-"))
        .map((cacheName) => caches.delete(cacheName)),
    );
  }
}

export function PwaRegistration() {
  const t = useT();
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null);

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      if (isProduction) {
        void navigator.serviceWorker
          .register("/service-worker.js", { scope: "/", updateViaCache: "none" })
          .catch(() => {
            // The site remains usable when service workers are unavailable or blocked.
          });
      } else {
        const hadController = Boolean(navigator.serviceWorker.controller);
        const alreadyReloaded = window.sessionStorage.getItem(DEV_SERVICE_WORKER_RESET_KEY) === "1";

        if (hadController && !alreadyReloaded) {
          window.sessionStorage.setItem(DEV_SERVICE_WORKER_RESET_KEY, "1");
        }

        void removeDevelopmentServiceWorker()
          .then(() => {
            // A stale development worker can keep serving old JS chunks and cause
            // hydration mismatches. Reload once after removing it.
            if (hadController && !alreadyReloaded) {
              window.location.reload();
            }
          })
          .catch(() => {
            // Development HMR still works when service-worker cleanup is blocked.
          });
      }
    }

    const handleInstallPrompt = (event: Event) => {
      event.preventDefault();
      if (window.localStorage.getItem("supplyhub-install-dismissed") !== "1") {
        setInstallEvent(event as InstallPromptEvent);
      }
    };
    const handleInstalled = () => {
      setInstallEvent(null);
    };

    window.addEventListener("beforeinstallprompt", handleInstallPrompt);
    window.addEventListener("appinstalled", handleInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", handleInstallPrompt);
      window.removeEventListener("appinstalled", handleInstalled);
    };
  }, []);

  if (!installEvent) return null;

  return (
    <aside className="fixed right-4 bottom-4 z-50 flex max-w-sm items-center gap-3 rounded-xl border border-border bg-surface p-4 shadow-xl">
      <p className="text-sm">{t("pwa.installPrompt")}</p>
      <button
        className="shrink-0 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground"
        onClick={() => void installEvent.prompt().then(() => setInstallEvent(null))}
        type="button"
      >
        {t("pwa.install")}
      </button>
      <button
        aria-label={t("pwa.dismiss")}
        className="shrink-0 rounded-md px-2 py-2 text-sm text-muted-foreground"
        onClick={() => {
          window.localStorage.setItem("supplyhub-install-dismissed", "1");
          setInstallEvent(null);
        }}
        type="button"
      >
        {t("pwa.dismiss")}
      </button>
    </aside>
  );
}
