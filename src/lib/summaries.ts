import "server-only";
import { getDb } from "@/lib/db";

/** A stored AI summary, safe to send to the client. */
export type DocumentSummary = {
  summary: string;
  provider: string;
  model: string;
  createdAt: string;
};

export function getSummary(documentId: string): DocumentSummary | undefined {
  return getDb()
    .prepare(
      `SELECT summary, provider, model, created_at AS createdAt
       FROM document_summaries WHERE document_id = ?`
    )
    .get(documentId) as DocumentSummary | undefined;
}

/** Saves the summary, replacing an older one for the same document. */
export function saveSummary(
  documentId: string,
  input: { summary: string; provider: string; model: string }
): DocumentSummary {
  getDb()
    .prepare(
      `INSERT INTO document_summaries (document_id, provider, model, summary)
       VALUES (@documentId, @provider, @model, @summary)
       ON CONFLICT (document_id) DO UPDATE SET
         provider = excluded.provider,
         model = excluded.model,
         summary = excluded.summary,
         created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
    )
    .run({ documentId, ...input });

  const saved = getSummary(documentId);
  if (!saved) throw new Error("Summary was not saved");
  return saved;
}
