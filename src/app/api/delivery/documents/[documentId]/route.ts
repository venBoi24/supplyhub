import { NextResponse } from "next/server";
import { z } from "zod";

import { getSessionActor } from "@/server/auth/session";
import { buildViewerContext } from "@/server/delivery/viewer";
import { canReadPrivateDocument } from "@/server/delivery/access";
import { getDocumentAccess } from "@/server/delivery/queries";
import { getStorage } from "@/server/storage/object-storage";
import { logger } from "@/lib/logging/logger";

const paramsSchema = z.object({ documentId: z.string().uuid() });

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ documentId: string }> },
) {
  const actor = await getSessionActor();
  if (!actor) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const parsed = paramsSchema.safeParse(await params);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid document id." }, { status: 400 });
  }

  const document = await getDocumentAccess(parsed.data.documentId);
  if (!document || document.deletedAt) {
    return NextResponse.json({ error: "Document not found." }, { status: 404 });
  }

  const viewer = await buildViewerContext(actor);
  const courier = document.courierApplication?.courier ?? null;
  const allowed = canReadPrivateDocument(viewer, {
    courierUserId: courier?.userId ?? null,
    companyUserId: document.company?.userId ?? null,
    courierVendorIds: courier
      ? [courier.vendorId, ...courier.vendorLinks.map((link) => link.vendorId)].filter(
          (id): id is string => id !== null,
        )
      : [],
    courierRegistrationSource: courier?.registrationSource ?? null,
  });
  if (!allowed) {
    logger.warn("delivery.document.access_denied", {
      documentId: document.id,
      actorId: actor.id,
    });
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const stored = await getStorage().get(document.storageKey);
  if (!stored) {
    return NextResponse.json({ error: "Document content is unavailable." }, { status: 404 });
  }

  return new NextResponse(new Uint8Array(stored.bytes), {
    headers: {
      "Content-Type": stored.contentType || document.contentType,
      "Content-Length": String(stored.bytes.byteLength),
      "Content-Disposition": `inline; filename="${document.id}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
