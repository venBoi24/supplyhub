import { WATCH_GIVE_UP_AFTER_MS } from "@/features/vendors/capture-watch";
import { isUnderReview } from "@/features/vendors/verification";
import { getDatabase } from "@/server/db/client";

/**
 * The only question a waiting desktop asks: has the phone's selfie landed yet?
 *
 * The page already reads the whole pack, but a poll every few seconds must not cost a whole pack —
 * this selects one document row and one handoff row, and nothing about their bytes. The answer is
 * deliberately small and deliberately derived from the database rather than from anything the
 * browser remembers, so a second tab, a woken laptop and a phone all agree about what has been
 * captured.
 */
export interface VerificationWatchState {
  selfie: {
    id: string;
    type: string;
    contentType: string;
    byteSize: number;
    createdAt: string;
  } | null;
  phoneOpened: boolean;
  frozen: boolean;
}

export async function readVerificationWatch(
  actorId: string,
): Promise<VerificationWatchState | null> {
  const since = new Date(Date.now() - WATCH_GIVE_UP_AFTER_MS);

  const vendor = await getDatabase().vendor.findUnique({
    where: { ownerId: actorId },
    select: {
      id: true,
      status: true,
      verificationStatus: true,
      documents: {
        where: { type: "SELFIE", deletedAt: null },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: {
          id: true,
          type: true,
          contentType: true,
          byteSize: true,
          createdAt: true,
        },
      },
      verificationHandoffs: {
        // Only a code from the current waiting window counts as "the phone opened it"; a redemption
        // from yesterday would otherwise leave a permanent green tick on a screen that is still dry.
        where: { redeemedAt: { not: null }, createdAt: { gte: since } },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { redeemedAt: true },
      },
    },
  });

  if (!vendor) return null;

  const document = vendor.documents[0];

  return {
    selfie: document
      ? {
          id: document.id,
          type: document.type,
          contentType: document.contentType,
          byteSize: document.byteSize,
          createdAt: document.createdAt.toISOString(),
        }
      : null,
    phoneOpened: vendor.verificationHandoffs.length > 0,
    frozen: isUnderReview(vendor),
  };
}
