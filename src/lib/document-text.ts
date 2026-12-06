import "server-only";
import { getPages, insertPages, type DocumentPage } from "@/lib/documents";
import { parsePdf } from "@/lib/pdf";
import { readFile } from "@/lib/storage";

/**
 * Returns the page text of a document. Documents uploaded before text
 * extraction existed have none stored yet: their PDF is parsed once here
 * and the result is saved, so later calls read from the database.
 *
 * Returns null if the stored PDF file is missing.
 */
export async function getDocumentPages(document: {
  id: string;
  storedName: string;
}): Promise<DocumentPage[] | null> {
  const stored = getPages(document.id);
  if (stored.length > 0) return stored;

  const bytes = await readFile(document.storedName);
  if (!bytes) return null;

  const { pages } = await parsePdf(new Uint8Array(bytes));
  // Another request may have extracted the same document meanwhile.
  if (getPages(document.id).length === 0) {
    insertPages(document.id, pages);
  }
  return getPages(document.id);
}
