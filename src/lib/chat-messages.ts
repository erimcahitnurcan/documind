import "server-only";
import { getDb } from "@/lib/db";

/** A chat message, safe to send to the client. */
export type ChatMessage = {
  id: number;
  role: "user" | "assistant";
  content: string;
  /** Pages the answer cites (assistant messages only; empty otherwise). */
  citations: number[];
  provider: string | null;
  model: string | null;
  createdAt: string;
};

type ChatMessageRow = Omit<ChatMessage, "citations"> & { citations: string | null };

const MAX_MESSAGES = 200;

const COLUMNS = `id, role, content, citations, provider, model, created_at AS createdAt`;

function toMessage(row: ChatMessageRow): ChatMessage {
  return { ...row, citations: row.citations ? (JSON.parse(row.citations) as number[]) : [] };
}

/** The most recent messages of a document's chat, oldest first. */
export function listMessages(documentId: string, limit = MAX_MESSAGES): ChatMessage[] {
  const safeLimit = Math.min(Math.max(1, limit), MAX_MESSAGES);
  const rows = getDb()
    .prepare(
      `SELECT * FROM (
         SELECT ${COLUMNS} FROM chat_messages WHERE document_id = ? ORDER BY id DESC LIMIT ?
       ) ORDER BY id`,
    )
    .all(documentId, safeLimit) as ChatMessageRow[];
  return rows.map(toMessage);
}

/**
 * Saves a question and its answer together, so the history always
 * alternates user/assistant (a failed answer saves nothing).
 */
export function saveExchange(
  documentId: string,
  question: string,
  answer: { content: string; citations: number[]; provider: string; model: string },
): ChatMessage[] {
  const db = getDb();
  const insert = db.prepare(
    `INSERT INTO chat_messages (document_id, role, content, citations, provider, model)
     VALUES (@documentId, @role, @content, @citations, @provider, @model)`,
  );
  const ids = db.transaction(() => [
    insert.run({ documentId, role: "user", content: question, citations: null, provider: null, model: null })
      .lastInsertRowid,
    insert.run({
      documentId,
      role: "assistant",
      content: answer.content,
      citations: JSON.stringify(answer.citations),
      provider: answer.provider,
      model: answer.model,
    }).lastInsertRowid,
  ])();

  const select = db.prepare(`SELECT ${COLUMNS} FROM chat_messages WHERE id = ?`);
  return ids.map((id) => toMessage(select.get(id) as ChatMessageRow));
}

/** Deletes a document's chat history and returns how many messages were removed. */
export function clearMessages(documentId: string): number {
  return getDb().prepare(`DELETE FROM chat_messages WHERE document_id = ?`).run(documentId).changes;
}
