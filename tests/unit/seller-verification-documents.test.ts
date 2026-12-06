// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/server/db/client", () => ({ getDatabase: vi.fn() }));
vi.mock("@/server/storage/object-storage", () => ({ getStorage: vi.fn() }));
vi.mock("@/server/audit/audit-log", () => ({ recordAuditEvent: vi.fn() }));
vi.mock("@/server/delivery/notifications", () => ({
  notifyUser: vi.fn(),
  notifyAdmins: vi.fn(),
}));

import { canReadVendorDocument, prepareVendorDocument } from "@/server/vendors/documents";
import {
  isAllowedStorageKey,
  isPrivateDocumentKey,
  isStorageKey,
  isVendorDocumentKey,
} from "@/server/storage/keys";

/**
 * Seller identity uploads must never become public objects. These tests pin the private key
 * shape and the "only your own documents" read rule, because a single wrong pattern here
 * would leak faces and national ID cards through a guessable URL.
 */

const VENDOR_ID = "2f0d0b6c-7c1e-4c21-9a5f-6a1d3b8e9c44";
const OTHER_VENDOR_ID = "9b7a1c2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x01]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a]);
const WEBP = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
]);

function selfie(overrides: Partial<Parameters<typeof prepareVendorDocument>[0]> = {}) {
  return prepareVendorDocument({
    vendorId: VENDOR_ID,
    type: "SELFIE",
    bytes: JPEG,
    contentType: "image/jpeg",
    ...overrides,
  });
}

describe("prepareVendorDocument", () => {
  it("addresses a valid face capture inside the private seller namespace", () => {
    const result = selfie();

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.document.storageKey).toMatch(
      new RegExp(`^vendor-documents/${VENDOR_ID}/[0-9a-f-]{36}\\.jpg$`),
    );
    expect(isVendorDocumentKey(result.document.storageKey)).toBe(true);
    expect(isAllowedStorageKey(result.document.storageKey)).toBe(true);
    expect(result.document.byteSize).toBe(JPEG.byteLength);
    expect(result.document.contentHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("keeps a seller upload out of the public product and courier namespaces", () => {
    const result = selfie();
    if (!result.ok) throw new Error("expected a prepared document");

    // /media serves isStorageKey objects only, so a vendor key can never be read there.
    expect(isStorageKey(result.document.storageKey)).toBe(false);
    expect(isPrivateDocumentKey(result.document.storageKey)).toBe(false);
  });

  it("gives every resubmission its own object instead of overwriting the reviewed one", () => {
    const first = selfie();
    const second = selfie();
    if (!first.ok || !second.ok) throw new Error("expected two prepared documents");

    expect(first.document.storageKey).not.toBe(second.document.storageKey);
  });

  it.each([
    ["png", PNG, "image/png"],
    ["webp", WEBP, "image/webp"],
    ["pdf", PDF, "application/pdf"],
  ])("accepts a real %s document", (_label, bytes, contentType) => {
    expect(selfie({ bytes, contentType, type: "NIDA_CARD" }).ok).toBe(true);
  });

  it("rejects a file whose extension disagrees with its declared type", () => {
    const result = selfie({ filename: "face.png" });

    expect(result).toEqual({ ok: false, error: "invalid_file_extension" });
  });

  it("rejects an unsupported type, an empty file, an oversized file and a fake image", () => {
    expect(selfie({ contentType: "image/svg+xml", bytes: JPEG }).ok).toBe(false);
    expect(selfie({ bytes: new Uint8Array(0) })).toEqual({ ok: false, error: "empty_file" });
    expect(selfie({ maxBytes: 4 })).toEqual({ ok: false, error: "file_too_large" });
    // Bytes that claim to be a JPEG but start with plain text.
    expect(selfie({ bytes: new Uint8Array([...Buffer.from("not an image")]) })).toEqual({
      ok: false,
      error: "invalid_file_signature",
    });
  });
});

describe("canReadVendorDocument", () => {
  const document = { vendorId: VENDOR_ID };
  const sellerActor = (vendorId: string | null) => ({
    id: "user-1",
    role: "VENDOR",
    vendor: vendorId ? { id: vendorId } : null,
  });

  it("lets a seller read their own uploads", () => {
    expect(canReadVendorDocument(sellerActor(VENDOR_ID), document)).toBe(true);
  });

  it("refuses another seller's upload, including a seller with no shop row", () => {
    expect(canReadVendorDocument(sellerActor(OTHER_VENDOR_ID), document)).toBe(false);
    expect(canReadVendorDocument(sellerActor(null), document)).toBe(false);
  });

  it("refuses a signed-in buyer and allows an administrator", () => {
    expect(canReadVendorDocument({ id: "user-2", role: "CUSTOMER", vendor: null }, document)).toBe(
      false,
    );
    expect(canReadVendorDocument({ id: "user-3", role: "ADMIN", vendor: null }, document)).toBe(
      true,
    );
  });
});
