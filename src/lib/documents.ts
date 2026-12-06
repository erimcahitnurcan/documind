import "server-only";
import { z } from "zod";
import { getDb } from "@/lib/db";

const documentIdSchema = z.uuid();

/** Document ids are server-generated UUIDs; reject anything else early. */
export function isValidDocumentId(id: string): boolean {
  return documentIdSchema.safeParse(id).success;
}

/** Document metadata that is safe to send to the client. */
export type DocumentInfo = {
  id: string;
  originalName: string;
  sizeBytes: number;
  /** Null for documents uploaded before page counting was added. */
  pageCount: number | null;
  createdAt: string;
};

/** Full database row, including server-only fields like the stored file name. */
type DocumentRow = DocumentInfo & { storedName: string };

const MAX_LIST_SIZE = 100;

// Column aliases map snake_case columns to camelCase fields.
const PUBLIC_COLUMNS = `id, original_name AS originalName, size_bytes AS sizeBytes, page_count AS pageCount, created_at AS createdAt`;

export function listDocuments(limit = MAX_LIST_SIZE): DocumentInfo[] {
  const safeLimit = Math.min(Math.max(1, limit), MAX_LIST_SIZE);
  return getDb()
    .prepare(`SELECT ${PUBLIC_COLUMNS} FROM documents ORDER BY created_at DESC LIMIT ?`)
    .all(safeLimit) as DocumentInfo[];
}

export function getDocumentRow(id: string): DocumentRow | undefined {
  return getDb()
    .prepare(`SELECT ${PUBLIC_COLUMNS}, stored_name AS storedName FROM documents WHERE id = ?`)
    .get(id) as DocumentRow | undefined;
}

export function createDocument(input: {
  id: string;
  originalName: string;
  storedName: string;
  sizeBytes: number;
  pageCount: number;
  pages: string[];
}): DocumentInfo {
  const db = getDb();
  // One transaction: a document is never saved without its page text.
  db.transaction(() => {
    db.prepare(
      `INSERT INTO documents (id, original_name, stored_name, size_bytes, page_count)
       VALUES (@id, @originalName, @storedName, @sizeBytes, @pageCount)`
    ).run(input);
    insertPages(input.id, input.pages);
  })();

  const created = getDocumentRow(input.id);
  if (!created) throw new Error("Document was not saved");
  return toDocumentInfo(created);
}

/** Text of one PDF page; page numbers start at 1. */
export type DocumentPage = { pageNumber: number; text: string };

/** Stores page text; index 0 of `pages` becomes page 1. */
export function insertPages(documentId: string, pages: string[]): void {
  const db = getDb();
  const insert = db.prepare(
    `INSERT INTO document_pages (document_id, page_number, text) VALUES (?, ?, ?)`
  );
  db.transaction(() => {
    pages.forEach((text, index) => insert.run(documentId, index + 1, text));
  })();
}

/** Returns the stored page text in page order (empty if not extracted yet). */
export function getPages(documentId: string): DocumentPage[] {
  return getDb()
    .prepare(
      `SELECT page_number AS pageNumber, text FROM document_pages
       WHERE document_id = ? ORDER BY page_number`
    )
    .all(documentId) as DocumentPage[];
}

/** Deletes the row and returns true if a document with this id existed. */
export function deleteDocument(id: string): boolean {
  return getDb().prepare(`DELETE FROM documents WHERE id = ?`).run(id).changes > 0;
}

/** Strips server-only fields before data leaves the server. */
export function toDocumentInfo(row: DocumentRow): DocumentInfo {
  return {
    id: row.id,
    originalName: row.originalName,
    sizeBytes: row.sizeBytes,
    pageCount: row.pageCount,
    createdAt: row.createdAt,
  };
}
