import {
  handleNotificationMarkRead,
  notificationMarkReadGet,
} from "@/server/notifications/read-handler";

/**
 * The seller workspace's read endpoint. The behaviour lives in `handleNotificationMarkRead` so every
 * surface settles rows through the same ownership checks; this file only pins the URL the studio's forms
 * already post to and the inbox a visitor whose session has gone returns to.
 */
export async function POST(request: Request) {
  return handleNotificationMarkRead(request, { inbox: "/vendor/notifications" });
}

export async function GET() {
  return notificationMarkReadGet();
}
