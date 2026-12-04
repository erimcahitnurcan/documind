import "server-only";

const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"
const MAX_NAME_LENGTH = 200;

/**
 * Checks the file signature ("magic bytes") instead of trusting the
 * file extension or the browser-supplied MIME type.
 */
export function isPdf(bytes: Uint8Array): boolean {
  return PDF_MAGIC.every((byte, i) => bytes[i] === byte);
}

/**
 * Cleans a client-supplied file name for display only.
 * It is stored in the database but never used as a path.
 */
export function sanitizeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  // Remove control characters and trim whitespace.
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return cleaned.slice(0, MAX_NAME_LENGTH) || "document.pdf";
}
