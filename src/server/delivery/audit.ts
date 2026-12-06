import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import type { AuditAction } from "@/generated/prisma/enums";
import { recordAuditEvent } from "@/server/audit/audit-log";

type AuditClient = Pick<Prisma.TransactionClient, "auditLog">;

export async function auditDelivery(
  client: AuditClient,
  input: {
    actorId: string | null;
    action: AuditAction;
    targetType: string;
    targetId: string | null;
    metadata?: Prisma.InputJsonValue;
  },
): Promise<void> {
  await recordAuditEvent(client as Prisma.TransactionClient, input);
}
