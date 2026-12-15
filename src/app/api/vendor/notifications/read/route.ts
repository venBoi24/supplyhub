import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { z } from "zod";

import {
  markAccountNotificationRead,
  markAllAccountNotificationsRead,
} from "@/features/account/notifications";
import { logger } from "@/lib/logging/logger";
import { getSessionActor } from "@/server/auth/session";
import { isSameOriginWrite } from "@/server/security/request-origin";

/**
 * Settles notifications in the seller workspace: one row when an `id` is posted, the whole inbox when it
 * is not.
 *
 * A route rather than a server action for the reason sign-out is one. A form aimed here is a browser
 * navigation whose reply is a 302 with no page inside it, so the badge changes as soon as the request
 * lands — and a device whose hydration never arrived still settles its notifications, which a React form
 * fallback cannot promise. Every destination is decided here, never accepted from the post.
 *
 * Two guards sit in front of the write. The request must originate from this site, because it is a
 * cookie-authenticated state change and a cross-origin post would otherwise let any page mark a signed-in
 * seller's inbox as read. And the row is addressed as `{ id, userId }` with `userId` taken from the
 * session, so an id lifted out of somebody else's inbox settles nothing at all.
 */
const readSchema = z.object({
  id: z.string().uuid().optional(),
  all: z.string().optional(),
});

export async function POST(request: Request) {
  if (!isSameOriginWrite(request)) {
    return NextResponse.json(
      { ok: false, reason: "cross_origin" },
      { status: 403, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const actor = await getSessionActor();

  if (!actor) {
    redirect("/sign-in?next=%2Fvendor%2Fnotifications");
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

  const { id, all } = parsed.data;
  const changed = id
    ? await markAccountNotificationRead(actor.id, id)
    : await markAllAccountNotificationsRead(actor.id);

  logger.info("studio.notifications_read", {
    userId: actor.id,
    scope: id ? "one" : "all",
    changed,
  });

  // A settled row is read from the database by the page it belongs to, so the seller lands on the full
  // message with the unread count already corrected behind it.
  redirect(id ? `/vendor/notifications/${id}` : "/vendor/notifications");
}

/** Nothing about reading a notification is a read operation; a GET here settles nothing. */
export async function GET() {
  return NextResponse.json(
    { ok: false, reason: "method_not_allowed" },
    { status: 405, headers: { Allow: "POST", "Cache-Control": "private, no-store" } },
  );
}
