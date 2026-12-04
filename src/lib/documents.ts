import "server-only";
import { getDb } from "@/lib/db";

/** Document metadata that is safe to send to the client. */
export type DocumentInfo = {
  id: string;
  originalName: string;
  sizeBytes: number;
  createdAt: string;
};

/** Full database row, including server-only fields like the stored file name. */
type DocumentRow = DocumentInfo & { storedName: string };

const MAX_LIST_SIZE = 100;

// Column aliases map snake_case columns to camelCase fields.
const PUBLIC_COLUMNS = `id, original_name AS originalName, size_bytes AS sizeBytes, created_at AS createdAt`;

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
}): DocumentInfo {
  getDb()
    .prepare(
      `INSERT INTO documents (id, original_name, stored_name, size_bytes)
       VALUES (@id, @originalName, @storedName, @sizeBytes)`
    )
    .run(input);

  const created = getDocumentRow(input.id);
  if (!created) throw new Error("Document was not saved");
  return toDocumentInfo(created);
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
    createdAt: row.createdAt,
  };
}
