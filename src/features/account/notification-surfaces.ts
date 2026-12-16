import type { UserRole } from "@/generated/prisma/enums";

/**
 * The only places a settled notification may be shown, one inbox per role.
 *
 * Reading a notice is the same write for every signed-in person — the row is addressed by the session's
 * user id — but where it is read back is not. A courier sent to the seller studio, or an administrator
 * sent to the buyer account, is bounced by that surface's own guard and loses the message they just
 * settled. So the destination is a table keyed by the role the server holds, and `readNotificationHref`
 * is the only way the read route turns a settled row into a redirect target. Nothing a post carries
 * chooses a destination.
 */
export const NOTIFICATION_SURFACES: Partial<Record<UserRole, string>> = {
  ADMIN: "/admin/notifications",
  VENDOR: "/vendor/notifications",
  COURIER: "/courier/notifications",
  CUSTOMER: "/account/notifications",
};

/**
 * A role comes out of a signed token, not out of a query string, but it is still input by the time a path
 * is built from it: anything the table does not know reads the buyer's inbox, which every signed-in
 * account has and which never authorises a workspace.
 */
export function notificationInboxHref(role: UserRole): string {
  return NOTIFICATION_SURFACES[role] ?? NOTIFICATION_SURFACES.CUSTOMER!;
}

/** The notice's own page on that role's surface. `id` is validated as a uuid by the caller. */
export function notificationDetailHref(role: UserRole, id: string): string {
  return `${notificationInboxHref(role)}/${id}`;
}
