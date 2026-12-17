export const SESSION_STATUS_ENDPOINT = "/api/auth/session/status";
export const SESSION_ACTIVITY_ENDPOINT = "/api/auth/session/activity";
export const SESSION_CHANNEL_NAME = "supplyhub.auth.session";
/** At most one activity renewal per this window while the user keeps interacting. */
export const ACTIVITY_THROTTLE_MS = 10_000;

export interface SessionTiming {
  idleExpiresAt: string;
  hardExpiresAt: string;
  serverNow: string;
  warningMs: number;
  graceMs: number;
}

export type SessionBroadcastMessage =
  | { type: "renewed"; timing: SessionTiming; senderId: string }
  | { type: "signed-out"; senderId: string };

export type SessionStatusResult =
  | { authenticated: true; phase: "active" | "warning"; timing: SessionTiming }
  | { authenticated: false; pending: boolean }
  | { unavailable: true };

export type ActivityResult =
  | { ok: true; timing: SessionTiming }
  | { ok: false; unauthenticated: boolean; unavailable: boolean };

export type SignOutOutcome = { ok: true; redirectTo: string } | { ok: false; reason: string };

export const SIGN_OUT_ENDPOINT = "/api/auth/sign-out";

function finiteTime(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function isSessionTiming(value: unknown): value is SessionTiming {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return (
    finiteTime(record.idleExpiresAt) !== null &&
    finiteTime(record.hardExpiresAt) !== null &&
    finiteTime(record.serverNow) !== null &&
    typeof record.warningMs === "number" &&
    Number.isFinite(record.warningMs) &&
    typeof record.graceMs === "number" &&
    Number.isFinite(record.graceMs)
  );
}

/** Converts server deadlines into this browser's clock without trusting the browser's clock. */
export function clientDeadline(
  timing: SessionTiming,
  receivedAtMs: number,
): { warningAtMs: number; hardAtMs: number } {
  const idle = Date.parse(timing.idleExpiresAt);
  const hard = Date.parse(timing.hardExpiresAt);
  const serverNow = Date.parse(timing.serverNow);
  return {
    warningAtMs: receivedAtMs + (idle - serverNow),
    hardAtMs: receivedAtMs + (hard - serverNow),
  };
}

export function secondsUntilDeadline(deadlineMs: number, nowMs: number): number {
  return Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000));
}

export function shouldPostActivity(input: {
  authenticated: boolean;
  warningOpen: boolean;
  trusted: boolean;
  lastSentAtMs: number | null;
  nowMs: number;
  throttleMs?: number;
}): boolean {
  if (!input.authenticated || input.warningOpen || !input.trusted) return false;
  if (input.lastSentAtMs === null) return true;
  const throttle = input.throttleMs ?? ACTIVITY_THROTTLE_MS;
  return input.nowMs - input.lastSentAtMs >= throttle;
}

/** Set while a sign-out request is in flight so session guards cannot race it with an expiry redirect. */
export function markSigningOut(active: boolean): void {
  if (typeof document === "undefined") return;
  if (active) {
    document.documentElement.dataset.signingOut = "true";
  } else {
    delete document.documentElement.dataset.signingOut;
  }
}

export function isSigningOut(): boolean {
  return typeof document !== "undefined" && document.documentElement.dataset.signingOut === "true";
}

function isSafeRedirect(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.startsWith("/") &&
    !value.startsWith("//") &&
    !value.includes("\\")
  );
}

export async function fetchSessionStatus(): Promise<SessionStatusResult> {
  try {
    const response = await fetch(SESSION_STATUS_ENDPOINT, {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    if (!response.ok) return { unavailable: true };
    const payload: unknown = await response.json();
    if (!payload || typeof payload !== "object") return { unavailable: true };
    const record = payload as Record<string, unknown>;

    if (record.authenticated === true && isSessionTiming(record.timing)) {
      return {
        authenticated: true,
        phase: record.phase === "warning" ? "warning" : "active",
        timing: record.timing,
      };
    }
    if (record.authenticated === false) {
      return { authenticated: false, pending: record.pending === true };
    }
    return { unavailable: true };
  } catch {
    return { unavailable: true };
  }
}

export async function postSessionActivity(): Promise<ActivityResult> {
  try {
    const response = await fetch(SESSION_ACTIVITY_ENDPOINT, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      keepalive: true,
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ event: "activity" }),
    });

    if (response.status === 401) {
      return { ok: false, unauthenticated: true, unavailable: false };
    }
    if (!response.ok) {
      return { ok: false, unauthenticated: false, unavailable: response.status >= 500 };
    }

    const payload: unknown = await response.json();
    if (!payload || typeof payload !== "object") {
      return { ok: false, unauthenticated: false, unavailable: true };
    }
    const record = payload as Record<string, unknown>;
    if (record.ok === true && isSessionTiming(record.timing)) {
      return { ok: true, timing: record.timing };
    }
    if (
      record.ok === false &&
      (record.reason === "unauthenticated" || record.authenticated === false)
    ) {
      return { ok: false, unauthenticated: true, unavailable: false };
    }
    return { ok: false, unauthenticated: false, unavailable: true };
  } catch {
    return { ok: false, unauthenticated: false, unavailable: true };
  }
}

/**
 * Ends the session on the server and only reports success when the JSON response proves it.
 * An opaque redirect, non-2xx, missing `ok:true`, or malformed redirect is a failure: the session
 * may still be live, so callers must keep the user signed in and show an error.
 */
export async function requestSignOut(
  input: { next?: string; everywhere?: boolean } = {},
): Promise<SignOutOutcome> {
  markSigningOut(true);
  try {
    const response = await fetch(SIGN_OUT_ENDPOINT, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "manual",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: new URLSearchParams({
        next: input.next ?? "/",
        everywhere: input.everywhere ? "1" : "0",
      }),
    });

    if (response.type === "opaqueredirect" || !response.ok) {
      markSigningOut(false);
      return { ok: false, reason: response.type === "opaqueredirect" ? "unverified" : "http" };
    }

    const payload: unknown = await response.json();
    if (!payload || typeof payload !== "object") {
      markSigningOut(false);
      return { ok: false, reason: "invalid_response" };
    }
    const record = payload as Record<string, unknown>;
    if (record.ok !== true || !isSafeRedirect(record.redirectTo)) {
      markSigningOut(false);
      return { ok: false, reason: "not_revoked" };
    }
    return { ok: true, redirectTo: record.redirectTo };
  } catch {
    markSigningOut(false);
    return { ok: false, reason: "network" };
  }
}
function randomId(): string {
  try {
    if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  } catch {
    /* fall through */
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/** Stable per-document id so a tab ignores the broadcasts it sent itself. */
export function getTabId(): string {
  if (typeof window !== "undefined") {
    const holder = window as Window & { __supplyhubAuthTabId?: string };
    if (!holder.__supplyhubAuthTabId) holder.__supplyhubAuthTabId = randomId();
    return holder.__supplyhubAuthTabId;
  }
  return randomId();
}

export function publishSessionBroadcast(
  message: { type: "renewed"; timing: SessionTiming } | { type: "signed-out" },
): void {
  if (typeof BroadcastChannel === "undefined") return;
  try {
    const channel = new BroadcastChannel(SESSION_CHANNEL_NAME);
    const payload: SessionBroadcastMessage = { ...message, senderId: getTabId() };
    channel.postMessage(payload);
    channel.close();
  } catch {
    /* BroadcastChannel unavailable or closed; status checks remain the source of truth */
  }
}

export function subscribeSessionBroadcast(
  handler: (message: SessionBroadcastMessage) => void,
): () => void {
  if (typeof BroadcastChannel === "undefined") return () => {};
  try {
    const channel = new BroadcastChannel(SESSION_CHANNEL_NAME);
    channel.onmessage = (event: MessageEvent<unknown>) => {
      const data = event.data;
      if (!data || typeof data !== "object") return;
      const record = data as Record<string, unknown>;
      if (typeof record.senderId !== "string" || record.senderId === getTabId()) return;
      if (record.type === "signed-out") {
        handler({ type: "signed-out", senderId: record.senderId });
        return;
      }
      if (record.type === "renewed" && isSessionTiming(record.timing)) {
        handler({ type: "renewed", timing: record.timing, senderId: record.senderId });
      }
    };
    return () => {
      channel.onmessage = null;
      channel.close();
    };
  } catch {
    return () => {};
  }
}
