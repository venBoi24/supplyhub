import {
  NotificationInboxDropdown,
  type NotificationInboxItem,
} from "@/components/notifications/notification-inbox-dropdown";
import { Skeleton } from "@/components/ui/skeleton";
import { ADMIN_INBOX_PREVIEW_COUNT, adminNotificationGroup } from "@/features/admin/notifications";
import {
  countUnreadAccountNotifications,
  listAccountNotifications,
} from "@/features/account/notifications";
import { studioNotificationMessage } from "@/features/vendors/studio-notifications";
import { getServerI18n } from "@/i18n/server";
import { getSessionActor } from "@/server/auth/session";

/**
 * Reads the administrator's own notices and turns them into display strings, so the panel stays a plain
 * client frame with no dictionary, no date formatting and no database in it.
 *
 * The rows are the same reads every other inbox uses, addressed by the session's user id, and the message
 * rules are the studio's: a stored key resolved against the active locale, the group name as the fallback,
 * and a body whose placeholders never resolved dropped rather than printed.
 *
 * An unread row posts itself to `/api/admin/notifications/read` on the way to the notice's own page, so the
 * badge moves as soon as the click lands even on a phone that never hydrated; that route sends the settled
 * row back to this surface because the session's role is ADMIN.
 */

const READ_ENDPOINT = "/api/admin/notifications/read";
export async function AdminNotificationsMenu() {
  const actor = await getSessionActor();

  if (!actor) {
    return null;
  }

  const [{ t, formatDate, formatTime }, unread, rows] = await Promise.all([
    getServerI18n(),
    countUnreadAccountNotifications(actor.id),
    listAccountNotifications(actor.id, ADMIN_INBOX_PREVIEW_COUNT),
  ]);

  const now = new Date();
  const items: NotificationInboxItem[] = rows.map((row) => {
    const group = adminNotificationGroup(row.type);
    const groupLabel = t(`admin.notifications.groups.${group}`);
    const { title, body } = studioNotificationMessage(t, row, groupLabel);
    const sameDay = new Date(row.createdAt).toDateString() === now.toDateString();

    return {
      id: row.id,
      title,
      body,
      when: sameDay ? formatTime(row.createdAt) : formatDate(row.createdAt),
      unread: row.readAt === null,
      group,
      groupLabel,
      href: `/admin/notifications/${row.id}`,
    };
  });

  return (
    <NotificationInboxDropdown
      unread={unread}
      items={items}
      viewAllHref="/admin/notifications"
      readEndpoint={READ_ENDPOINT}
      labels={{
        aria:
          unread > 0
            ? t("admin.notifications.bellUnread", { count: unread })
            : t("admin.notifications.bell"),
        heading: t("admin.notifications.heading"),
        emptyTitle: t("admin.notifications.emptyTitle"),
        emptyBody: t("admin.notifications.emptyBody"),
        viewAll: t("admin.notifications.viewAll"),
        markAll: t("admin.notifications.markAll"),
        openAria: t("admin.notifications.openAria"),
      }}
    />
  );
}

export function AdminNotificationsMenuSkeleton() {
  return (
    <div aria-hidden="true" className="grid size-11 place-items-center rounded-md lg:size-10">
      <Skeleton className="size-4" />
    </div>
  );
}
