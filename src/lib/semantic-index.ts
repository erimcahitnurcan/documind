import "server-only";
import { embedTexts, getEmbeddingModel } from "@/lib/ai/embeddings";
import { chunkPages } from "@/lib/chunking";
import { getDb } from "@/lib/db";
import type { DocumentPage } from "@/lib/documents";

// Documents being indexed right now, so an upload and a question arriving at
// the same time do not embed the same document twice.
const running = new Map<string, Promise<void>>();

/** True if the document has embeddings from the configured model. */
export function isIndexed(documentId: string): boolean {
  const model = getEmbeddingModel();
  if (!model) return false;
  return Boolean(
    getDb()
      .prepare(`SELECT 1 FROM document_chunks WHERE document_id = ? AND model = ? LIMIT 1`)
      .get(documentId, model),
  );
}

/**
 * Splits the pages into chunks, embeds them and stores the vectors. Does
 * nothing if the document is already indexed with the configured model;
 * embeddings from another model are replaced.
 */
export function indexDocument(documentId: string, pages: DocumentPage[]): Promise<void> {
  const existing = running.get(documentId);
  if (existing) return existing;

  const job = buildIndex(documentId, pages).finally(() => running.delete(documentId));
  running.set(documentId, job);
  return job;
}

async function buildIndex(documentId: string, pages: DocumentPage[]): Promise<void> {
  const model = getEmbeddingModel();
  if (!model || isIndexed(documentId)) return;

  const chunks = chunkPages(pages);
  if (chunks.length === 0) return; // no text (e.g. a scanned PDF)

  const vectors = await embedTexts(
    chunks.map((chunk) => chunk.text),
    "document",
  );

  const db = getDb();
  // The document may have been deleted while embedding was running.
  if (!db.prepare(`SELECT 1 FROM documents WHERE id = ?`).get(documentId)) return;

  const insert = db.prepare(
    `INSERT INTO document_chunks (document_id, page_number, text, embedding, model)
     VALUES (?, ?, ?, ?, ?)`,
  );
  db.transaction(() => {
    db.prepare(`DELETE FROM document_chunks WHERE document_id = ?`).run(documentId);
    chunks.forEach((chunk, i) => {
      const vector = vectors[i];
      insert.run(
        documentId,
        chunk.pageNumber,
        chunk.text,
        Buffer.from(vector.buffer, vector.byteOffset, vector.byteLength),
        model,
      );
    });
  })();
}

/** A stored chunk with its vector. */
export type StoredChunk = { pageNumber: number; text: string; embedding: Float32Array };

/** All chunks of a document embedded with the configured model. */
export function getChunks(documentId: string): StoredChunk[] {
  const model = getEmbeddingModel();
  if (!model) return [];
  const rows = getDb()
    .prepare(
      `SELECT page_number AS pageNumber, text, embedding FROM document_chunks
       WHERE document_id = ? AND model = ? ORDER BY id`,
    )
    .all(documentId, model) as { pageNumber: number; text: string; embedding: Buffer }[];

  // Copy into a fresh buffer: SQLite blobs are not guaranteed to be aligned
  // for a Float32Array view.
  return rows.map((row) => ({
    pageNumber: row.pageNumber,
    text: row.text,
    embedding: new Float32Array(Uint8Array.from(row.embedding).buffer),
  }));
}

/**
 * Ranks the document's pages by meaning: the question is embedded and
 * compared with every chunk; a page scores as high as its best chunk.
 * Returns page numbers, most similar first.
 */
export async function rankPagesBySimilarity(
  documentId: string,
  question: string,
  signal?: AbortSignal,
): Promise<number[]> {
  const chunks = getChunks(documentId);
  if (chunks.length === 0) return [];

  const [query] = await embedTexts([question], "query", signal);
  const best = new Map<number, number>();
  for (const chunk of chunks) {
    // Both vectors have unit length, so the dot product is the cosine similarity.
    let score = 0;
    for (let i = 0; i < query.length; i++) score += query[i] * chunk.embedding[i];
    if (score > (best.get(chunk.pageNumber) ?? -Infinity)) best.set(chunk.pageNumber, score);
  }
  return [...best.entries()].sort((a, b) => b[1] - a[1]).map(([page]) => page);
}
