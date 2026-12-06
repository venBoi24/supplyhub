"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { logger } from "@/lib/logging/logger";
import { getSessionActor } from "@/server/auth/session";
import { getDatabase } from "@/server/db/client";

/**
 * Clears the unread badge on the signed-in account's own inbox. The id comes from the
 * session, and `readAt: null` keeps the write idempotent — a second press updates zero
 * rows rather than rewriting timestamps.
 */
export async function markAccountNotificationsReadAction(): Promise<void> {
  const actor = await getSessionActor();

  if (!actor) {
    redirect("/sign-in?next=/account/notifications");
  }

  const result = await getDatabase().notification.updateMany({
    where: { userId: actor.id, readAt: null },
    data: { readAt: new Date() },
  });

  revalidatePath("/account/notifications");
  revalidatePath("/account");
  logger.info("account.notifications_marked_read", { userId: actor.id, count: result.count });

  redirect(result.count > 0 ? "/account/notifications?read=1" : "/account/notifications");
}
