// @vitest-environment node

import { describe, expect, it } from "vitest";

import {
  SIGNUP_COURIER_DOCUMENT_MAX_BYTES,
  documentExtensionFor,
  documentFilenameMatchesContentType,
  validateDocumentBytes,
} from "@/features/delivery/document-rules";
import {
  isAllowedStorageKey,
  isPrivateDocumentKey,
  isStorageKey,
  PRIVATE_DOCUMENT_KEY_PATTERN,
} from "@/server/storage/keys";

const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const webp = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]);

describe("courier document validation", () => {
  it.each([
    ["application/pdf", pdf],
    ["image/jpeg", jpeg],
    ["image/png", png],
    ["image/webp", webp],
  ] as const)("accepts a valid %s file", (contentType, bytes) => {
    expect(validateDocumentBytes(bytes, contentType)).toBeNull();
  });

  it("rejects unsupported content types", () => {
    expect(validateDocumentBytes(pdf, "application/zip")).toBe("invalid_content_type");
  });

  it("rejects empty files", () => {
    expect(validateDocumentBytes(new Uint8Array(), "application/pdf")).toBe("empty_file");
  });

  it("rejects content whose magic bytes do not match the claimed type", () => {
    expect(validateDocumentBytes(pdf, "image/png")).toBe("invalid_file_signature");
  });

  it("enforces the smaller sign-up size cap", () => {
    const tooLarge = new Uint8Array(SIGNUP_COURIER_DOCUMENT_MAX_BYTES + 1);
    tooLarge.set(pdf.subarray(0, 4));

    expect(
      validateDocumentBytes(tooLarge, "application/pdf", SIGNUP_COURIER_DOCUMENT_MAX_BYTES),
    ).toBe("file_too_large");
  });

  it("cross-checks the filename extension against the MIME type", () => {
    expect(documentFilenameMatchesContentType("national-id.pdf", "application/pdf")).toBe(true);
    expect(documentFilenameMatchesContentType("national-id.PDF", "application/pdf")).toBe(true);
    expect(documentFilenameMatchesContentType("national-id.jpg", "image/jpeg")).toBe(true);
    expect(documentFilenameMatchesContentType("national-id.jpeg", "image/jpeg")).toBe(true);
    expect(documentFilenameMatchesContentType("national-id.exe", "application/pdf")).toBe(false);
    expect(documentExtensionFor("image/webp")).toBe("webp");
  });
});

describe("private courier document storage", () => {
  const privateKey =
    "courier-documents/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.pdf";

  it("keeps courier documents outside the public product namespace", () => {
    expect(PRIVATE_DOCUMENT_KEY_PATTERN.test(privateKey)).toBe(true);
    expect(isPrivateDocumentKey(privateKey)).toBe(true);
    expect(isAllowedStorageKey(privateKey)).toBe(true);
    expect(isStorageKey(privateKey)).toBe(false);
  });

  it("still accepts only product keys through the public media key predicate", () => {
    const publicKey =
      "products/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.jpg";

    expect(isStorageKey(publicKey)).toBe(true);
    expect(isPrivateDocumentKey(publicKey)).toBe(false);
  });

  it("does not accept path traversal or arbitrary folders", () => {
    expect(isAllowedStorageKey("../courier-documents/id.pdf")).toBe(false);
    expect(isAllowedStorageKey("courier-documents/id.pdf")).toBe(false);
    expect(
      isAllowedStorageKey(
        "private/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.pdf",
      ),
    ).toBe(false);
  });
});
