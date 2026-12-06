const UUID_SEGMENT = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

export const STORAGE_KEY_PATTERN = new RegExp(
  `^products/${UUID_SEGMENT}/${UUID_SEGMENT}\\.(jpg|png|webp|gif|avif|bmp)$`,
);

/**
 * Private delivery documents live outside the public product namespace. Keeping
 * this pattern separate guarantees they can never be served by `/media`.
 */
export const PRIVATE_DOCUMENT_KEY_PATTERN = new RegExp(
  `^courier-documents/${UUID_SEGMENT}/${UUID_SEGMENT}\\.(jpg|png|webp|pdf)$`,
);

/**
 * Seller verification uploads (face selfie, NIDA, ordinary documents). Separate from the
 * courier namespace so a vendor object can never be read through a courier route and vice
 * versa. Same extensions: nothing but images and PDFs is ever accepted here.
 */
export const VENDOR_DOCUMENT_KEY_PATTERN = new RegExp(
  `^vendor-documents/${UUID_SEGMENT}/${UUID_SEGMENT}\\.(jpg|png|webp|pdf)$`,
);

export const CONTENT_TYPE_BY_EXTENSION = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
  bmp: "image/bmp",
} as const;

const CONTENT_TYPE_BY_STORAGE_EXTENSION: Record<string, string> = {
  ...CONTENT_TYPE_BY_EXTENSION,
  pdf: "application/pdf",
};

export type ImageExtension = keyof typeof CONTENT_TYPE_BY_EXTENSION;

export function isStorageKey(value: string): boolean {
  return STORAGE_KEY_PATTERN.test(value);
}

export function isPrivateDocumentKey(value: string): boolean {
  return PRIVATE_DOCUMENT_KEY_PATTERN.test(value);
}

export function isVendorDocumentKey(value: string): boolean {
  return VENDOR_DOCUMENT_KEY_PATTERN.test(value);
}

export function isAllowedStorageKey(value: string): boolean {
  return isStorageKey(value) || isPrivateDocumentKey(value) || isVendorDocumentKey(value);
}

export function contentTypeForKey(key: string): string | null {
  const extension = key.slice(key.lastIndexOf(".") + 1).toLowerCase();

  return CONTENT_TYPE_BY_STORAGE_EXTENSION[extension] ?? null;
}

export function mediaUrlForKey(key: string): string {
  return `/media/${key}`;
}
