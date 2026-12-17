import { NextResponse } from "next/server";

import { logger } from "@/lib/logging/logger";
import {
  revokeAllAuthSessionsForUser,
  revokeCurrentAuthSession,
} from "@/server/auth/auth-sessions";
import { getCurrentAuthSession } from "@/server/auth/session";
import { getDatabase } from "@/server/db/client";
import { isSameOriginWrite } from "@/server/security/request-origin";

/**
 * The one way a session ends.
 *
 * The request is cookie-authenticated, so it is guarded against cross-site writes and the
 * destination is restricted to a root-relative path on this site. Unlike a client-side redirect,
 * the server answer itself carries the verdict: a JSON body for hydrated callers (`Accept:
 * application/json`) and a 303 for plain HTML forms, always with deterministic `Set-Cookie`
 * deletions and `Cache-Control: no-store`.
 *
 * Revocation is database-first. If the row (or the account's other rows, for "sign out
 * everywhere") cannot be retired, the route answers 503 and does not delete the cookie or claim
 * success — a logout that failed must never look like one that worked. Expired/revoked cookies
 * are idempotent: clearing them is still a success, because there is no live session to retire.
 */

/** Where the "sign out everywhere" button lands: the sign-in page, told why. */
const EVERYWHERE_TARGET = "/sign-in?signout=all";
const NO_STORE = "private, no-store, max-age=0, must-revalidate";

/** Query strings are expected (`?next=%2Fvendor`), protocol schemes are not. */
const SAFE_PATH = /^\/[A-Za-z0-9\-_.~:/?&=%+#]*$/;

/**
 * Only a root-relative path on this site, and never a protocol-relative `//host`.
 *
 * `new URL(next, origin)` would happily accept `//evil.example`, and a backslash is read as a slash by
 * some browsers, so both shapes are refused rather than normalised.
 */
function safeNext(value: FormDataEntryValue | null, fallback: string): string {
  if (typeof value !== "string") return fallback;
  if (value.startsWith("//") || value.includes("\\")) return fallback;
  return SAFE_PATH.test(value) ? value : fallback;
}

async function readFields(request: Request): Promise<FormData | null> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.includes("application/x-www-form-urlencoded")) return null;
  return request.formData().catch(() => null);
}

function wantsJson(request: Request): boolean {
  return (request.headers.get("accept") ?? "").toLowerCase().includes("application/json");
}

/** True when the browser sent any Auth.js session cookie (plain, secure-prefixed, or chunked). */
function hasAuthSessionCookie(request: Request): boolean {
  const cookie = request.headers.get("cookie") ?? "";
  return /(?:^|;\s*)(?:__Secure-)?authjs\.session-token(?:\.\d+)?=/.test(cookie);
}

/**
 * Deterministic deletions for every shape the session cookie can take: the plain HTTP name, the
 * `__Secure-` HTTPS name, and Auth.js chunk suffixes. Both prefixes are cleared because the
 * request itself may be served behind a proxy whose public scheme differs; a browser ignores
 * cookies for another path/name and the matching one is deleted either way.
 */
function sessionCookieDeletionHeaders(): string[] {
  const expires = "Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT";
  const names: Array<{ name: string; secure: boolean }> = [];
  const maxChunks = 6;

  for (const [base, secure] of [
    ["authjs.session-token", false],
    ["__Secure-authjs.session-token", true],
    ["authjs.callback-url", false],
    ["__Secure-authjs.callback-url", true],
  ] as const) {
    const variants = base.includes("session-token")
      ? [base, ...Array.from({ length: maxChunks }, (_, index) => `${base}.${index}`)]
      : [base];
    for (const name of variants) {
      names.push({ name, secure });
    }
  }

  return names.map(
    ({ name, secure }) =>
      `${name}=; Path=/; HttpOnly; SameSite=Lax; ${expires}${secure ? "; Secure" : ""}`,
  );
}

function withCookies(response: NextResponse, cookies: string[]): NextResponse {
  for (const cookie of cookies) {
    response.headers.append("Set-Cookie", cookie);
  }
  return response;
}

function jsonResult(
  body: Record<string, unknown>,
  status: number,
  cookies: string[] = [],
): NextResponse {
  return withCookies(
    NextResponse.json(body, {
      status,
      headers: { "Cache-Control": NO_STORE, Pragma: "no-cache" },
    }),
    cookies,
  );
}

function failureResponse(request: Request): NextResponse {
  if (wantsJson(request)) {
    return jsonResult({ ok: false, reason: "revocation_failed" }, 503);
  }
  return new NextResponse("Sign out failed. Please try again.", {
    status: 503,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": NO_STORE,
    },
  });
}

function successResponse(request: Request, target: string): NextResponse {
  const cookies = sessionCookieDeletionHeaders();

  if (wantsJson(request)) {
    return jsonResult({ ok: true, redirectTo: target }, 200, cookies);
  }

  return withCookies(
    new NextResponse(null, {
      status: 303,
      headers: {
        Location: target,
        "Cache-Control": NO_STORE,
        Pragma: "no-cache",
      },
    }),
    cookies,
  );
}

export async function POST(request: Request) {
  if (!isSameOriginWrite(request)) {
    return jsonResult({ ok: false, reason: "cross_origin" }, 403);
  }

  const fields = await readFields(request);
  const everywhere = fields?.get("everywhere") === "1";
  const nextTarget = safeNext(fields?.get("next") ?? null, "/");
  let target = everywhere ? EVERYWHERE_TARGET : nextTarget;

  let current;
  try {
    current = await getCurrentAuthSession();
  } catch (error: unknown) {
    logger.error("auth.sign_out_session_read_failed", { error: String(error) });
    return failureResponse(request);
  }

  if (!current.sessionId) {
    // An expired/revoked cookie on a reachable database is idempotent to clear. When a cookie
    // was present yet Auth.js produced no session, confirm the database is actually reachable
    // before claiming success — otherwise an outage masquerades as an already-ended session.
    if (hasAuthSessionCookie(request)) {
      try {
        await getDatabase().$queryRaw`SELECT 1`;
      } catch (error: unknown) {
        logger.error("auth.sign_out_database_unreachable", { error: String(error) });
        return failureResponse(request);
      }
    }
    if (everywhere && !current.userId) {
      target = "/sign-in";
    }
    return successResponse(request, target);
  }

  if (!current.userId) {
    logger.error("auth.sign_out_missing_user", {});
    return failureResponse(request);
  }

  try {
    if (everywhere) {
      await revokeAllAuthSessionsForUser({
        userId: current.userId,
        reason: "sign_out_all",
      });
    } else {
      await revokeCurrentAuthSession({
        sessionId: current.sessionId,
        userId: current.userId,
        reason: "sign_out",
      });
    }
  } catch (error: unknown) {
    logger.error("auth.sign_out_revocation_failed", {
      userId: current.userId,
      everywhere,
      error: String(error),
    });
    return failureResponse(request);
  }

  return successResponse(request, target);
}

/** A GET here cannot mean anything except a mistake, and must not clear anyone's session. */
export async function GET() {
  return NextResponse.json(
    { ok: false, reason: "use_post" },
    { status: 405, headers: { Allow: "POST", "Cache-Control": NO_STORE } },
  );
}
