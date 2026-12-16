import "server-only";

import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { z } from "zod";

import {
  notificationDetailHref,
  notificationInboxHref,
} from "@/features/account/notification-surfaces";
import {
  markAccountNotificationRead,
  markAllAccountNotificationsRead,
} from "@/features/account/notifications";
import { logger } from "@/lib/logging/logger";
import { getSessionActor } from "@/server/auth/session";
import { isSameOriginWrite } from "@/server/security/request-origin";

/**
 * Settles notifications for whoever owns them: one row when an `id` is posted, the whole inbox when it is
 * not.
 *
 * A route rather than a server action for the reason sign-out is one. A form aimed here is a browser
 * navigation whose reply is a 302 with no page inside it, so the badge changes as soon as the request
 * lands — and a device whose hydration never arrived still settles its notifications, which a React form
 * fallback cannot promise. Every destination is decided here, never accepted from the post.
 *
 * Two guards sit in front of the write. The request must originate from this site, because it is a
 * cookie-authenticated state change and a cross-origin post would otherwise let any page mark a signed-in
 * account's inbox as read. And the row is addressed as `{ id, userId }` with `userId` taken from the
 * session, so an id lifted out of somebody else's inbox settles nothing at all.
 *
 * `inbox` names the surface the endpoint belongs to. It decides only where a visitor whose session has gone
 * is sent back to after signing in again. Where a settled notice is read never comes from it: that is the
 * session's role resolved through `NOTIFICATION_SURFACES`, so an administrator, a seller, a courier and a
 * buyer posting the same shape each land on their own inbox instead of four roles sharing the seller's.
 */
const readSchema = z.object({
  id: z.string().uuid().optional(),
  all: z.string().optional(),
});

export interface NotificationReadRouteOptions {
  /** Where a visitor whose session has gone returns after signing in again. */
  inbox: string;
  /**
   * Set on an endpoint that sits inside the administrator's workspace. The write is scoped to the session's
   * own rows either way, so this is not what authorises the write — it is what stops a stranger driving an
   * admin-surface endpoint, which is the only difference between the two URLs.
   */
  requiresAdmin?: boolean;
}

export async function handleNotificationMarkRead(
  request: Request,
  options: NotificationReadRouteOptions,
): Promise<NextResponse> {
  const { inbox, requiresAdmin = false } = options;

  if (!isSameOriginWrite(request)) {
    return NextResponse.json(
      { ok: false, reason: "cross_origin" },
      { status: 403, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const actor = await getSessionActor();

  if (!actor) {
    redirect(`/sign-in?next=${encodeURIComponent(inbox)}`);
  }

  // The same rule `canPerformAdminAction` applies, written as a test rather than a call because that helper
  // throws for a suspended account and a form post must be answered with its 403, not a crash.
  if (requiresAdmin && (actor.role !== "ADMIN" || actor.status !== "ACTIVE")) {
    return NextResponse.json(
      { ok: false, reason: "forbidden" },
      { status: 403, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const contentType = request.headers.get("content-type") ?? "";
  const fields = contentType.includes("application/x-www-form-urlencoded")
    ? await request.formData().catch(() => null)
    : null;
  const parsed = readSchema.safeParse({
    id: fields?.get("id") ?? undefined,
    all: fields?.get("all") ?? undefined,
  });

  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, reason: "invalid" },
      { status: 400, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const { id } = parsed.data;
  const changed = id
    ? await markAccountNotificationRead(actor.id, id)
    : await markAllAccountNotificationsRead(actor.id);

  logger.info("notifications.mark_read", {
    userId: actor.id,
    role: actor.role,
    scope: id ? "one" : "all",
    changed,
  });

  // A settled row is read from the database by the page it belongs to, so the visitor lands on the full
  // message with the unread count already corrected behind it.
  redirect(id ? notificationDetailHref(actor.role, id) : notificationInboxHref(actor.role));
}

/** Nothing about reading a notification is a read operation; a GET here settles nothing. */
export function notificationMarkReadGet(): NextResponse {
  return NextResponse.json(
    { ok: false, reason: "method_not_allowed" },
    { status: 405, headers: { Allow: "POST", "Cache-Control": "private, no-store" } },
  );
}
