/**
 * Shared rules for private courier documents. These are deliberately framework
 * free so the sign-up form, the delivery actions and unit tests all enforce the
 * same content-type, size and magic-byte checks.
 */

export const ALLOWED_DOCUMENT_CONTENT_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
] as const;

export type AllowedDocumentContentType = (typeof ALLOWED_DOCUMENT_CONTENT_TYPES)[number];

export type DocumentFileExtension = "jpg" | "png" | "webp" | "pdf";

/** Existing dashboard upload cap. */
export const COURIER_DOCUMENT_MAX_BYTES = 15 * 1024 * 1024;

/**
 * Sign-up uploads share one server-action request, so they need a smaller cap
 * than the standalone document uploader. Larger scans can be added later from
 * the courier dashboard.
 */
export const SIGNUP_COURIER_DOCUMENT_MAX_BYTES = 1_500_000;
export const SIGNUP_COURIER_DOCUMENTS_TOTAL_MAX_BYTES = 4_500_000;

/**
 * Identity verification sends all three captures in one server-action request,
 * so each is capped at the same 5 MB the product image path already enforces.
 * A larger scan can still be uploaded one at a time from the documents page.
 */
export const IDENTITY_DOCUMENT_MAX_BYTES = 5 * 1024 * 1024;

const EXTENSION_BY_CONTENT_TYPE: Record<AllowedDocumentContentType, DocumentFileExtension> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

export type DocumentValidationError =
  | "invalid_content_type"
  | "invalid_file_extension"
  | "file_too_large"
  | "empty_file"
  | "invalid_file_signature";

export function isAllowedDocumentContentType(
  contentType: string,
): contentType is AllowedDocumentContentType {
  return (ALLOWED_DOCUMENT_CONTENT_TYPES as readonly string[]).includes(contentType);
}

export function documentExtensionFor(contentType: string): DocumentFileExtension | null {
  return isAllowedDocumentContentType(contentType) ? EXTENSION_BY_CONTENT_TYPE[contentType] : null;
}

/**
 * The client controls both the filename and the MIME type, so the extension is
 * only ever used as a cross-check against the type derived from the bytes.
 */
export function documentFilenameMatchesContentType(filename: string, contentType: string): boolean {
  const expected = documentExtensionFor(contentType);
  if (!expected) return false;

  const rawExtension = filename.slice(filename.lastIndexOf(".") + 1).toLowerCase();
  const extension = rawExtension === "jpeg" ? "jpg" : rawExtension;
  return extension === expected;
}

export function verifyDocumentMagicBytes(bytes: Uint8Array, contentType: string): boolean {
  if (contentType === "application/pdf") {
    return bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46; // %PDF
  }

  if (contentType === "image/jpeg") {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }

  if (contentType === "image/png") {
    return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  }

  if (contentType === "image/webp") {
    return (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }

  return false;
}

export function validateDocumentBytes(
  bytes: Uint8Array,
  contentType: string,
  maxBytes: number = COURIER_DOCUMENT_MAX_BYTES,
): DocumentValidationError | null {
  if (!isAllowedDocumentContentType(contentType)) return "invalid_content_type";
  if (bytes.byteLength === 0) return "empty_file";
  if (bytes.byteLength > maxBytes) return "file_too_large";
  if (!verifyDocumentMagicBytes(bytes, contentType)) return "invalid_file_signature";
  return null;
}
