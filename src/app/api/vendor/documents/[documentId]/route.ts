import { NextResponse } from "next/server";
import { z } from "zod";

import { canReadVendorDocument, getVendorDocumentAccess } from "@/server/vendors/documents";
import { getSessionActor } from "@/server/auth/session";
import { logger } from "@/lib/logging/logger";
import { getStorage } from "@/server/storage/object-storage";

const paramsSchema = z.object({ documentId: z.string().uuid() });

/**
 * The only way a seller verification upload is ever served. `/media` refuses these keys,
 * so an image of somebody's NIDA card cannot leak through a public URL, a shared link or
 * the service-worker cache: every response is private and uncacheable.
 */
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

  const document = await getVendorDocumentAccess(parsed.data.documentId);
  if (!document || document.deletedAt) {
    return NextResponse.json({ error: "Document not found." }, { status: 404 });
  }

  if (!canReadVendorDocument(actor, document)) {
    logger.warn("vendor.document.access_denied", {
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
