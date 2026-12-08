import { redirect } from "next/navigation";
import { NextResponse } from "next/server";

import { logger } from "@/lib/logging/logger";
import { signOut } from "@/server/auth/config";
import { getSessionActor } from "@/server/auth/session";
import { getDatabase } from "@/server/db/client";
import { isSameOriginWrite } from "@/server/security/request-origin";

/**
 * The one way a session ends.
 *
 * Sign-out used to be a server action that called Auth.js with `redirectTo: "/"`. That works — the
 * cookie is cleared — but the response to the click is not the cookie deletion, it is the *rendered
 * home page*: Next streams the redirect target inside the action reply, so on this marketplace's
 * remote database the seller stares at an unchanged screen for five to eight seconds after pressing
 * the button. On a phone that reads exactly like the click was ignored, which is why the same complaint
 * came back after the menu item itself was fixed.
 *
 * A form that posts here is a browser navigation instead. The reply is a 302 with no page inside it,
 * so the browser commits immediately and shows its own loading state, and the work of answering the
 * next page belongs to that page. A hydrated tab can do better again: `useSignOut` posts here with
 * `fetch`, then moves the client router, which paints the route's `loading.tsx` skeleton the moment the
 * session is gone rather than waiting for any document. Both paths arrive at the same place, and the
 * no-JavaScript path is why this is a route and not an action — a React form fallback is a `javascript:`
 * URL, so a device whose hydration never arrived could not sign out at all.
 *
 * Two guards sit in front of it. `isSameOriginWrite` is required because the request is a
 * cookie-authenticated state change: without it, any page on the internet could log a signed-in seller
 * out by getting them to submit a form (a CSRF logout is a nuisance attack, and an annoying one — the
 * seller mid-verification loses nothing but trust). And the destination is never taken on trust either:
 * `next` has to be a path on this site, or this endpoint becomes an open redirect that hands a signed
 * out user to somebody else's page.
 */

/** Where the "sign out everywhere" button lands: the sign-in page, told why. */
const EVERYWHERE_TARGET = "/sign-in?signout=all";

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

export async function POST(request: Request) {
  if (!isSameOriginWrite(request)) {
    return NextResponse.json(
      { ok: false, reason: "cross_origin" },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  const fields = await readFields(request);
  const everywhere = fields?.get("everywhere") === "1";
  const actor = await getSessionActor();

  // Every other session this account has open, retired by the version bump the JWT check reads.
  // The caller's own cookie is deleted below regardless, so an unauthenticated post changes nothing.
  if (everywhere) {
    if (!actor) redirect("/sign-in");

    try {
      await getDatabase().user.update({
        where: { id: actor.id },
        data: { sessionVersion: { increment: 1 } },
      });
    } catch (error: unknown) {
      logger.error("auth.sign_out_everywhere_error", { actorId: actor.id, error: String(error) });
      // Say nothing about the failure to the browser: this is a logout, and a logout that reports an
      // error is indistinguishable from one that did not happen. The local session still ends.
    }
  }

  await signOut({ redirect: false });

  redirect(everywhere ? EVERYWHERE_TARGET : safeNext(fields?.get("next") ?? null, "/"));
}

/** A GET here cannot mean anything except a mistake, and must not clear anyone's session. */
export async function GET() {
  return NextResponse.json(
    { ok: false, reason: "use_post" },
    { status: 405, headers: { Allow: "POST", "Cache-Control": "no-store" } },
  );
}
