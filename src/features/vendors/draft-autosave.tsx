"use client";

import { AlertCircle, Check, CloudOff, Loader2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { useT } from "@/i18n/client";

/**
 * Debounced auto-save for one onboarding form.
 *
 * The shape is deliberately small: a form says "something changed", this decides when it is worth
 * a request, and the server decides what a change means. Everything that must survive a reload
 * lives on the server, so the only thing this hook keeps in memory is the payload the server last
 * acknowledged — which is what stops an unchanged form from saving again, and what makes a retried
 * request carry the newest typing instead of the oldest.
 *
 * That newest typing is mirrored in `latestRef` on every change, because a form on its way out of
 * the page cannot be read: React detaches refs before the unmount cleanup runs, so a flush that
 * waited for an in-flight request to settle would find an empty form and lose the last burst of
 * words. The mirror is what makes the `pagehide`, `visibilitychange` and unmount flushes real.
 *
 * Nothing here is written to localStorage or sessionStorage. An onboarding draft is another
 * person's company, phone number and address, and a shared machine should never hold it.
 */

export type DraftStatus = "idle" | "saving" | "saved" | "failed" | "offline";

export type OnboardingDraftStep = "company" | "shop";

/** Long enough that a pause between words is free, short enough that typing never feels unsaved. */
const DEBOUNCE_MS = 1200;
const RETRY_BACKOFF_MS = 1000;
const RETRY_MAX_DELAY_MS = 30_000;
const RETRY_MAX_ATTEMPTS = 6;

export interface OnboardingDraft {
  status: DraftStatus;
  /** Rejections of the draft rules only — capacity, never requiredness. */
  fieldErrors: Record<string, string>;
  markDirty: () => void;
  flush: () => void;
}

interface Payload {
  values: Record<string, unknown>;
  serialized: string;
}

type Send = (input: { keepalive: boolean }) => Promise<void>;
type ScheduleRetry = (overrideMs: number | null) => void;

/** Reasons that describe a state change. Saving the same text again cannot fix any of them. */
const TERMINAL_REASONS = new Set([
  "unauthenticated",
  "cross-origin",
  "no-row",
  "step-closed",
  "malformed",
  "payload_too_large",
]);

/**
 * The route answers every rejection with a `reason`, but a proxy or a cold server can answer with
 * an HTML error page instead. The status alone is enough to tell a dead session from a hiccup, and
 * a spinner that never stops would be the worst possible thing to show somebody who has been
 * signed out.
 */
const TERMINAL_STATUS: Record<number, string> = {
  400: "malformed",
  401: "unauthenticated",
  403: "cross-origin",
  404: "no-row",
  409: "step-closed",
  413: "payload_too_large",
};

export function useOnboardingDraft(
  step: OnboardingDraftStep,
  collect: () => Record<string, unknown>,
): OnboardingDraft {
  const collectRef = useRef(collect);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightRef = useRef(false);
  const queuedRef = useRef<Payload | null>(null);
  const latestRef = useRef<Payload | null>(null);
  const acknowledgedRef = useRef<string | null>(null);
  const attemptRef = useRef(0);
  const mountedRef = useRef(true);
  const sendRef = useRef<Send>(async () => {});
  const retryRef = useRef<ScheduleRetry>(() => {});

  useEffect(() => {
    collectRef.current = collect;
  }, [collect]);

  const [status, setStatus] = useState<DraftStatus>("idle");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  /** Reads the form and keeps the answer, so the text outlives the field it was typed in. */
  const read = useCallback((): Payload | null => {
    const values = collectRef.current();
    // Nothing at all means the form has left the page, not that the seller deleted everything:
    // every collector reports one key per field, blank values included.
    if (Object.keys(values).length === 0) return latestRef.current;
    const next: Payload = { values, serialized: JSON.stringify(values) };
    latestRef.current = next;
    return next;
  }, []);

  /** `null` when there is nothing new to send. */
  const pendingPayload = useCallback((): Payload | null => {
    const next = read();
    return next && next.serialized !== acknowledgedRef.current ? next : null;
  }, [read]);

  /** Telling the seller the request failed is only honest if it did fail on a live connection. */
  const failureStatus = (): DraftStatus =>
    typeof navigator !== "undefined" && navigator.onLine === false ? "offline" : "failed";

  const send = useCallback<Send>(
    async ({ keepalive }) => {
      const captured = queuedRef.current;
      queuedRef.current = null;

      if (inFlightRef.current) {
        // One request at a time keeps the writes ordered; the newest payload runs straight after.
        const live = pendingPayload();
        if (live) queuedRef.current = live;
        return;
      }

      // The live form wins over the capture: it carries any keystroke made while the last request
      // was in the air. The capture is what is left when the form has already gone.
      const next = pendingPayload() ?? captured;
      if (!next || next.serialized === acknowledgedRef.current) return;

      inFlightRef.current = true;
      if (mountedRef.current) setStatus("saving");

      let saved = false;

      try {
        const response = await fetch("/api/vendor/onboarding/draft", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ step, values: next.values }),
          credentials: "same-origin",
          // The only way a request can outlive the page that sent it.
          keepalive,
        });
        const result = (await response.json().catch(() => null)) as {
          ok?: boolean;
          reason?: string;
          fieldErrors?: Record<string, string>;
        } | null;
        const reason = result?.reason ?? TERMINAL_STATUS[response.status];

        if (response.ok && result?.ok) {
          acknowledgedRef.current = next.serialized;
          attemptRef.current = 0;
          if (mountedRef.current) setFieldErrors({});
          saved = true;
        } else if (reason === "invalid") {
          // Retrying identical text fails identically, so this waits for the next keystroke and
          // puts the reason beside the field that caused it.
          if (mountedRef.current) {
            if (result?.fieldErrors) setFieldErrors(result.fieldErrors);
            setStatus("failed");
          }
          attemptRef.current = RETRY_MAX_ATTEMPTS;
        } else if (reason && TERMINAL_REASONS.has(reason)) {
          attemptRef.current = RETRY_MAX_ATTEMPTS;
          if (mountedRef.current) setStatus("failed");
        } else if (reason === "rate_limited") {
          retryRef.current(RETRY_MAX_DELAY_MS);
        } else {
          // Offline, a proxy, or a server that is restarting mid-keystroke.
          retryRef.current(null);
        }
      } catch {
        // Offline, a dropped connection, or the server restarting mid-keystroke.
        retryRef.current(null);
      } finally {
        inFlightRef.current = false;
      }

      if (saved && mountedRef.current) setStatus("saved");

      if (queuedRef.current) {
        queuedRef.current = null;
        // A page that is going away needs a request that survives it; a page still on screen does not.
        void sendRef.current({ keepalive: !mountedRef.current });
      }
    },
    [pendingPayload, step],
  );

  const scheduleRetry = useCallback<ScheduleRetry>(
    (overrideMs) => {
      // A retry needs a page to retry for. Once it is gone, the keepalive flush is the last word.
      if (!mountedRef.current) return;

      attemptRef.current += 1;
      setStatus(failureStatus());

      if (attemptRef.current > RETRY_MAX_ATTEMPTS) return;

      const delay =
        overrideMs ??
        Math.min(RETRY_MAX_DELAY_MS, RETRY_BACKOFF_MS * 2 ** (attemptRef.current - 1));

      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        // The server may have caught up, or the seller may have stopped typing. Either way there is
        // no point sending text the server already has.
        if (!mountedRef.current || !pendingPayload()) return;
        void sendRef.current({ keepalive: false });
      }, delay);
    },
    [pendingPayload],
  );

  // The timer and the listeners call whichever version of these two closures is newest, and a
  // retry can only be scheduled from an event or a timer — both run after the commit that set them.
  useEffect(() => {
    sendRef.current = send;
    retryRef.current = scheduleRetry;
  });

  const markDirty = useCallback(() => {
    if (!mountedRef.current) return;

    // Mirror the words now, while the form is certainly still here to read them from.
    read();

    const lostConnection = typeof navigator !== "undefined" && navigator.onLine === false;

    // Without a connection there is nothing to promise. The text stays queued, the `online`
    // listener runs it, and the seller is told the truth in the meantime.
    //
    // Backoff keeps its own clock: typing while the server is unreachable leaves the retry timer
    // alone — it picks up the new text when it fires — instead of opening a request per keystroke.
    if (attemptRef.current > 0 && attemptRef.current <= RETRY_MAX_ATTEMPTS && timerRef.current) {
      setStatus(lostConnection ? "offline" : "failed");
      return;
    }

    setStatus(lostConnection ? "offline" : "saving");
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      attemptRef.current = 0;
      if (mountedRef.current) void sendRef.current({ keepalive: false });
    }, DEBOUNCE_MS);
  }, [read]);

  const flush = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    // Read before deciding: this runs on the way out of the page, where the form is already gone
    // and only the mirror is left.
    const next = read();
    if (!next || next.serialized === acknowledgedRef.current) return;

    attemptRef.current = 0;
    void sendRef.current({ keepalive: true });
  }, [read]);

  // Navigating away or closing the tab must not silently drop what has been typed, and coming back
  // online must not wait for the next keystroke.
  useEffect(() => {
    mountedRef.current = true;

    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    const onPageHide = () => flush();
    const onOnline = () => {
      attemptRef.current = 0;
      void sendRef.current({ keepalive: false });
    };
    const onOffline = () => {
      if (mountedRef.current) setStatus("offline");
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    return () => {
      mountedRef.current = false;
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = null;
      queuedRef.current = null;
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      flush();
    };
  }, [flush]);

  return { status, fieldErrors, markDirty, flush };
}

const DRAFT_ICON: Record<DraftStatus, typeof Check | null> = {
  idle: null,
  saving: Loader2,
  saved: Check,
  failed: AlertCircle,
  offline: CloudOff,
};

export function DraftSaveIndicator({ draft }: { draft: OnboardingDraft }) {
  const t = useT();
  const Icon = DRAFT_ICON[draft.status];

  if (!Icon) return null;

  const label =
    draft.status === "saving"
      ? t("studio.onboarding.draftSaving")
      : draft.status === "saved"
        ? t("studio.onboarding.draftSaved")
        : draft.status === "offline"
          ? t("studio.onboarding.draftOffline")
          : t("studio.onboarding.draftFailed");

  const tone =
    draft.status === "failed" || draft.status === "offline"
      ? "flex items-center gap-1.5 text-xs text-danger"
      : "flex items-center gap-1.5 text-xs text-muted-foreground";

  return (
    <p role="status" aria-live="polite" className={tone}>
      <Icon
        className={draft.status === "saving" ? "size-3.5 animate-spin" : "size-3.5"}
        aria-hidden="true"
      />
      {label}
    </p>
  );
}
