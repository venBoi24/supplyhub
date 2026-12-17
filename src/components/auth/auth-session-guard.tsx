"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { IdleWarningDialog, type IdleWarningError } from "@/components/auth/idle-warning-dialog";
import { navigateDocument, reloadDocument } from "@/components/auth/navigate-document";
import {
  ACTIVITY_THROTTLE_MS,
  clientDeadline,
  fetchSessionStatus,
  isSigningOut,
  postSessionActivity,
  publishSessionBroadcast,
  requestSignOut,
  secondsUntilDeadline,
  shouldPostActivity,
  subscribeSessionBroadcast,
  type SessionTiming,
} from "@/features/auth/session-client";

const TRUSTED_ACTIVITY_EVENTS = ["pointerdown", "keydown", "touchstart", "wheel"] as const;
const ACTIVITY_RETRY_DELAY_MS = 5_000;
const COUNTDOWN_TICK_MS = 250;
const SIGN_OUT_FORM_SELECTOR = 'form[action="/api/auth/sign-out"]';

function isSignOutControl(event: Event): boolean {
  const target = event.target;
  return target instanceof Element && target.closest(SIGN_OUT_FORM_SELECTOR) !== null;
}

export function expiredRedirectPath(pathname: string): string {
  const current = pathname || "/";
  const skipNext =
    current === "/" ||
    current === "/sign-in" ||
    current.startsWith("/sign-in?") ||
    current.startsWith("/sign-in/") ||
    current === "/verify-sign-in" ||
    current.startsWith("/verify-sign-in?");
  if (skipNext) return "/sign-in?expired=1";
  return `/sign-in?expired=1&next=${encodeURIComponent(current)}`;
}

export function AuthSessionGuard() {
  const pathname = usePathname() ?? "/";

  const [warningOpen, setWarningOpen] = useState(false);
  const [expired, setExpired] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [continuing, setContinuing] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState<IdleWarningError>(null);

  const mountedRef = useRef(true);
  const pathnameRef = useRef(pathname);
  const authenticatedRef = useRef(false);
  const warningOpenRef = useRef(false);
  const expiredRef = useRef(false);
  const warningAtRef = useRef<number | null>(null);
  const hardAtRef = useRef<number | null>(null);
  const lastSentAtRef = useRef<number | null>(null);
  const requestSeqRef = useRef(0);
  const pendingContinueRef = useRef(false);
  const pendingSignOutRef = useRef(false);
  const warningTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hardTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const countdownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopCountdown = useCallback(() => {
    if (countdownTimerRef.current !== null) {
      clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
  }, []);

  const clearTimers = useCallback(() => {
    if (warningTimerRef.current !== null) {
      clearTimeout(warningTimerRef.current);
      warningTimerRef.current = null;
    }
    if (hardTimerRef.current !== null) {
      clearTimeout(hardTimerRef.current);
      hardTimerRef.current = null;
    }
    stopCountdown();
  }, [stopCountdown]);

  const runSignOut = useCallback(async (nextPath: string) => {
    if (pendingSignOutRef.current) return;
    pendingSignOutRef.current = true;
    if (!mountedRef.current) {
      pendingSignOutRef.current = false;
      return;
    }
    setSigningOut(true);
    setError(null);

    const outcome = await requestSignOut({ next: nextPath });
    if (!mountedRef.current) {
      pendingSignOutRef.current = false;
      return;
    }
    if (outcome.ok) {
      publishSessionBroadcast({ type: "signed-out" });
      navigateDocument(outcome.redirectTo);
      return;
    }

    pendingSignOutRef.current = false;
    setSigningOut(false);
    setError("signout");
  }, []);

  const expireSession = useCallback(() => {
    // A sign-out already owns the navigation; letting an expiry redirect race it would land on
    // the wrong notice or keep a second sign-out request alive after the first succeeded.
    if (isSigningOut()) return;
    clearTimers();
    requestSeqRef.current += 1;
    pendingContinueRef.current = false;
    setContinuing(false);
    warningOpenRef.current = true;
    setWarningOpen(true);
    expiredRef.current = true;
    setExpired(true);
    setSecondsLeft(0);
    authenticatedRef.current = false;
    void runSignOut(expiredRedirectPath(pathnameRef.current));
  }, [clearTimers, runSignOut]);

  const openWarning = useCallback(() => {
    if (expiredRef.current) return;
    warningOpenRef.current = true;
    setWarningOpen(true);
    const remaining = () => {
      const hardAt = hardAtRef.current;
      return hardAt === null ? 0 : secondsUntilDeadline(hardAt, Date.now());
    };
    setSecondsLeft(remaining());
    if (countdownTimerRef.current === null) {
      countdownTimerRef.current = setInterval(() => {
        const nextRemaining = remaining();
        setSecondsLeft(nextRemaining);
        if (nextRemaining <= 0) expireSession();
      }, COUNTDOWN_TICK_MS);
    }
  }, [expireSession]);

  const closeWarning = useCallback(() => {
    stopCountdown();
    warningOpenRef.current = false;
    setWarningOpen(false);
    expiredRef.current = false;
    setExpired(false);
    setContinuing(false);
    setError(null);
    setSecondsLeft(0);
  }, [stopCountdown]);

  const scheduleTimings = useCallback(
    (timing: SessionTiming, receivedAtMs: number) => {
      const deadline = clientDeadline(timing, receivedAtMs);
      warningAtRef.current = deadline.warningAtMs;
      hardAtRef.current = deadline.hardAtMs;

      if (warningTimerRef.current !== null) {
        clearTimeout(warningTimerRef.current);
        warningTimerRef.current = null;
      }
      if (hardTimerRef.current !== null) {
        clearTimeout(hardTimerRef.current);
        hardTimerRef.current = null;
      }

      if (deadline.hardAtMs <= receivedAtMs) {
        expireSession();
        return;
      }

      if (deadline.warningAtMs <= receivedAtMs) {
        openWarning();
      } else {
        if (warningOpenRef.current) closeWarning();
        warningTimerRef.current = setTimeout(() => {
          warningTimerRef.current = null;
          if (authenticatedRef.current && !expiredRef.current) openWarning();
        }, deadline.warningAtMs - receivedAtMs);
      }

      hardTimerRef.current = setTimeout(() => {
        hardTimerRef.current = null;
        if (authenticatedRef.current && !expiredRef.current) expireSession();
      }, deadline.hardAtMs - receivedAtMs);
    },
    [closeWarning, expireSession, openWarning],
  );

  const refreshStatus = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    const result = await fetchSessionStatus();
    if (!mountedRef.current || seq !== requestSeqRef.current) return;

    if ("unavailable" in result) return;

    if (result.authenticated) {
      const wasAuthenticated = authenticatedRef.current;
      authenticatedRef.current = true;
      if (!wasAuthenticated) lastSentAtRef.current = null;
      scheduleTimings(result.timing, Date.now());
      return;
    }

    if (result.pending) {
      clearTimers();
      authenticatedRef.current = false;
      warningAtRef.current = null;
      hardAtRef.current = null;
      lastSentAtRef.current = null;
      if (warningOpenRef.current) closeWarning();
      return;
    }

    const wasAuthenticated = authenticatedRef.current;
    authenticatedRef.current = false;
    lastSentAtRef.current = null;
    if (wasAuthenticated || expiredRef.current) {
      if (isSigningOut()) {
        clearTimers();
        return;
      }
      expireSession();
      return;
    }
    clearTimers();
    warningAtRef.current = null;
    hardAtRef.current = null;
    if (warningOpenRef.current) closeWarning();
  }, [clearTimers, closeWarning, expireSession, scheduleTimings]);

  const recordActivity = useCallback(() => {
    const nowMs = Date.now();
    lastSentAtRef.current = nowMs;
    const seq = ++requestSeqRef.current;
    void (async () => {
      const result = await postSessionActivity();
      if (!mountedRef.current || seq !== requestSeqRef.current) return;
      if (result.ok) {
        scheduleTimings(result.timing, Date.now());
        publishSessionBroadcast({ type: "renewed", timing: result.timing });
        return;
      }
      if (result.unauthenticated) {
        if (!isSigningOut()) expireSession();
        return;
      }
      lastSentAtRef.current = Date.now() - ACTIVITY_THROTTLE_MS + ACTIVITY_RETRY_DELAY_MS;
    })();
  }, [expireSession, scheduleTimings]);

  const handleTrustedActivity = useCallback(
    (event: Event) => {
      if (!event.isTrusted) return;
      if (isSignOutControl(event)) return;
      if (!authenticatedRef.current || warningOpenRef.current || expiredRef.current) return;
      const nowMs = Date.now();
      const allowed = shouldPostActivity({
        authenticated: true,
        warningOpen: false,
        trusted: true,
        lastSentAtMs: lastSentAtRef.current,
        nowMs,
      });
      if (!allowed) return;
      recordActivity();
    },
    [recordActivity],
  );

  const handleContinue = useCallback(async () => {
    if (pendingContinueRef.current || pendingSignOutRef.current || expiredRef.current) return;
    pendingContinueRef.current = true;
    setContinuing(true);
    setError(null);
    const seq = ++requestSeqRef.current;

    const result = await postSessionActivity();
    if (!mountedRef.current || seq !== requestSeqRef.current) {
      pendingContinueRef.current = false;
      if (mountedRef.current) setContinuing(false);
      return;
    }

    pendingContinueRef.current = false;
    setContinuing(false);
    if (result.ok) {
      lastSentAtRef.current = Date.now();
      closeWarning();
      scheduleTimings(result.timing, Date.now());
      publishSessionBroadcast({ type: "renewed", timing: result.timing });
      return;
    }
    if (result.unauthenticated) {
      if (!isSigningOut()) expireSession();
      return;
    }
    setError("continue");
  }, [closeWarning, expireSession, scheduleTimings]);

  const handleDialogSignOut = useCallback(() => {
    void runSignOut(expiredRef.current ? expiredRedirectPath(pathnameRef.current) : "/");
  }, [runSignOut]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestSeqRef.current += 1;
      clearTimers();
    };
  }, [clearTimers]);

  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  useEffect(() => {
    // Defer to a task so the status read never sets state synchronously inside the effect.
    const timer = window.setTimeout(() => {
      void refreshStatus();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [pathname, refreshStatus]);

  useEffect(() => {
    const unsubscribe = subscribeSessionBroadcast((message) => {
      if (!mountedRef.current) return;
      if (message.type === "renewed") {
        if (authenticatedRef.current) scheduleTimings(message.timing, Date.now());
        return;
      }
      reloadDocument();
    });
    return unsubscribe;
  }, [scheduleTimings]);

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === "visible") void refreshStatus();
    };
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) reloadDocument();
    };
    const handlePopState = () => {
      if (authenticatedRef.current) void refreshStatus();
    };

    for (const name of TRUSTED_ACTIVITY_EVENTS) {
      window.addEventListener(name, handleTrustedActivity, { capture: true, passive: true });
    }
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("pageshow", handlePageShow);
    window.addEventListener("popstate", handlePopState);

    return () => {
      for (const name of TRUSTED_ACTIVITY_EVENTS) {
        window.removeEventListener(name, handleTrustedActivity, true);
      }
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("pageshow", handlePageShow);
      window.removeEventListener("popstate", handlePopState);
    };
  }, [handleTrustedActivity, refreshStatus]);

  return (
    <IdleWarningDialog
      open={warningOpen}
      expired={expired}
      secondsLeft={secondsLeft}
      continuing={continuing}
      signingOut={signingOut}
      error={error}
      onContinue={() => void handleContinue()}
      onSignOut={handleDialogSignOut}
    />
  );
}
