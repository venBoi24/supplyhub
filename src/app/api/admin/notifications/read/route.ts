import {
  handleNotificationMarkRead,
  notificationMarkReadGet,
} from "@/server/notifications/read-handler";

/**
 * The administrator's read endpoint, which is what the header bell posts to. Rows are addressed by the
 * session's own user id, and `requiresAdmin` keeps a stranger off an endpoint that sits inside the admin
 * workspace; the settled notice is then read back on `/admin/notifications`, never on a seller's surface.
 */
export async function POST(request: Request) {
  return handleNotificationMarkRead(request, {
    inbox: "/admin/notifications",
    requiresAdmin: true,
  });
}

export async function GET() {
  return notificationMarkReadGet();
}
