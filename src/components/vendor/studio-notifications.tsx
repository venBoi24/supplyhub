import {
  NotificationInboxDropdown,
  type NotificationInboxItem,
} from "@/components/notifications/notification-inbox-dropdown";
import {
  countUnreadAccountNotifications,
  listAccountNotifications,
} from "@/features/account/notifications";
import {
  STUDIO_INBOX_PREVIEW_COUNT,
  studioNotificationGroup,
  studioNotificationMessage,
} from "@/features/vendors/studio-notifications";
import { getServerI18n } from "@/i18n/server";
import { getSessionActor } from "@/server/auth/session";
import { Skeleton } from "@/components/ui/skeleton";

/** The seller's notices are settled by the route that already authorises this studio. */
const READ_ENDPOINT = "/api/vendor/notifications/read";

/**
 * Reads what the seller's inbox holds and turns it into display strings, so the dropdown itself is a plain
 * client frame with no dictionary, no date formatting and no database in it.
 *
 * `userId` is taken from the session rather than from anywhere the page was allowed to ask for, which is
 * the whole reason one account can never read another's notices. Bodies are resolved against the active
 * locale, and a message whose placeholders never resolved is dropped rather than printed raw — the same
 * rule the courier inbox applies, so a seller never sees `{shipmentNumber}` where a number belongs.
 */
export async function StudioNotificationsMenu({ previewCount }: { previewCount?: number }) {
  const actor = await getSessionActor();

  if (!actor) {
    return null;
  }

  const [{ t, formatDate, formatTime }, unread, rows] = await Promise.all([
    getServerI18n(),
    countUnreadAccountNotifications(actor.id),
    listAccountNotifications(actor.id, previewCount ?? STUDIO_INBOX_PREVIEW_COUNT),
  ]);

  const now = new Date();
  const items: NotificationInboxItem[] = rows.map((row) => {
    const group = studioNotificationGroup(row.type);
    const groupLabel = t(`studio.notifications.groups.${group}`);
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
      href: `/vendor/notifications/${row.id}`,
    };
  });

  return (
    <NotificationInboxDropdown
      unread={unread}
      items={items}
      readEndpoint={READ_ENDPOINT}
      viewAllHref="/vendor/notifications"
      labels={{
        aria:
          unread > 0
            ? t("studio.nav.notificationsUnread", { count: unread })
            : t("studio.nav.notifications"),
        heading: t("studio.notifications.heading"),
        emptyTitle: t("studio.notifications.emptyTitle"),
        emptyBody: t("studio.notifications.emptyBody"),
        viewAll: t("studio.notifications.viewAll"),
        markAll: t("studio.notifications.markAll"),
        openAria: t("studio.notifications.openAria"),
      }}
    />
  );
}

export function StudioNotificationsMenuSkeleton() {
  return (
    <div aria-hidden="true" className="grid size-11 place-items-center rounded-md lg:size-9">
      <Skeleton className="size-4" />
    </div>
  );
}
