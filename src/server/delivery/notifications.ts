import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { getDatabase } from "@/server/db/client";
import { logger } from "@/lib/logging/logger";

export interface NotifyInput {
  userId: string;
  type: string;
  titleKey: string;
  bodyKey: string;
  /** Stable key so retried workflows never duplicate a notification. */
  dedupeKey?: string;
  data?: Prisma.InputJsonValue;
}

/**
 * Persist a per-user notification. Failures are logged and swallowed: a notification
 * must never roll back a valid business operation. Call this AFTER a transaction has
 * committed, never inside one (a failed insert would abort the transaction).
 */
export async function notifyUser(input: NotifyInput): Promise<void> {
  const db = getDatabase();

  try {
    if (input.dedupeKey) {
      await db.notification.createMany({
        data: [
          {
            userId: input.userId,
            type: input.type,
            titleKey: input.titleKey,
            bodyKey: input.bodyKey,
            dedupeKey: input.dedupeKey,
            data: input.data,
          },
        ],
        skipDuplicates: true,
      });
      return;
    }

    await db.notification.create({
      data: {
        userId: input.userId,
        type: input.type,
        titleKey: input.titleKey,
        bodyKey: input.bodyKey,
        data: input.data,
      },
    });
  } catch (error) {
    logger.error("notification.create.failed", {
      userId: input.userId,
      type: input.type,
      error: String(error),
    });
  }
}

export async function notifyMany(inputs: readonly NotifyInput[]): Promise<void> {
  await Promise.all(inputs.map((input) => notifyUser(input)));
}

/**
 * Fan an alert out to every active administrator. `notifications.dedupe_key` is
 * unique across the whole table rather than per user, so the caller's key is
 * suffixed with the recipient id to give each admin their own row.
 */
export async function notifyAdmins(
  input: Omit<NotifyInput, "userId"> & { dedupeKey: string },
): Promise<void> {
  const db = getDatabase();

  let recipients: { id: string }[];
  try {
    recipients = await db.user.findMany({
      where: { role: "ADMIN", status: "ACTIVE" },
      select: { id: true },
    });
  } catch (error) {
    logger.error("notification.admin_lookup_failed", {
      type: input.type,
      error: String(error),
    });
    return;
  }

  await notifyMany(
    recipients.map((admin) => ({
      ...input,
      userId: admin.id,
      dedupeKey: `${input.dedupeKey}:${admin.id}`,
    })),
  );
}
