import "server-only";
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { getEnv } from "@/lib/env";

let db: Database.Database | undefined;

/**
 * Returns the shared SQLite connection, creating the database file and
 * schema on first use.
 */
export function getDb(): Database.Database {
  if (db) return db;

  const dbPath = path.resolve(getEnv().DATABASE_PATH);
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  db = new Database(dbPath);
  db.pragma("journal_mode = WAL"); // better concurrency for reads during writes
  db.pragma("foreign_keys = ON");
  migrate(db);
  return db;
}

/**
 * Schema migrations, applied in order. Never edit an existing entry:
 * add a new one at the end instead. The database stores how many have
 * run in SQLite's built-in `user_version` field.
 */
const MIGRATIONS: string[] = [
  // 1: documents table
  `CREATE TABLE IF NOT EXISTS documents (
    id            TEXT PRIMARY KEY,
    original_name TEXT NOT NULL,
    stored_name   TEXT NOT NULL UNIQUE,
    size_bytes    INTEGER NOT NULL,
    created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  // 2: page count (NULL for documents uploaded before this migration)
  `ALTER TABLE documents ADD COLUMN page_count INTEGER`,
  // 3: extracted text per page (used for summaries, chat and citations)
  `CREATE TABLE IF NOT EXISTS document_pages (
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    page_number INTEGER NOT NULL,
    text        TEXT NOT NULL,
    PRIMARY KEY (document_id, page_number)
  )`,
  // 4: cached AI summary (one per document; regenerating replaces it)
  `CREATE TABLE IF NOT EXISTS document_summaries (
    document_id TEXT PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
    provider    TEXT NOT NULL,
    model       TEXT NOT NULL,
    summary     TEXT NOT NULL,
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  // 5: full-text search index over page text (SQLite FTS5, BM25 ranking).
  // It stores no copy of the text; triggers keep it in sync with
  // document_pages, and 'rebuild' indexes pages that already exist.
  // remove_diacritics lets "gunes" match "Güneş" and "grosse" match "große".
  `CREATE VIRTUAL TABLE IF NOT EXISTS document_pages_fts USING fts5(
     text,
     content = 'document_pages',
     content_rowid = 'rowid',
     tokenize = 'unicode61 remove_diacritics 2'
   );
   CREATE TRIGGER IF NOT EXISTS document_pages_fts_insert AFTER INSERT ON document_pages BEGIN
     INSERT INTO document_pages_fts (rowid, text) VALUES (new.rowid, new.text);
   END;
   CREATE TRIGGER IF NOT EXISTS document_pages_fts_delete AFTER DELETE ON document_pages BEGIN
     INSERT INTO document_pages_fts (document_pages_fts, rowid, text) VALUES ('delete', old.rowid, old.text);
   END;
   CREATE TRIGGER IF NOT EXISTS document_pages_fts_update AFTER UPDATE ON document_pages BEGIN
     INSERT INTO document_pages_fts (document_pages_fts, rowid, text) VALUES ('delete', old.rowid, old.text);
     INSERT INTO document_pages_fts (rowid, text) VALUES (new.rowid, new.text);
   END;
   INSERT INTO document_pages_fts (document_pages_fts) VALUES ('rebuild');`,
  // 6: chat history per document. citations is a JSON array of page numbers
  // (assistant messages only) that were checked against the pages given to
  // the model.
  `CREATE TABLE IF NOT EXISTS chat_messages (
     id          INTEGER PRIMARY KEY AUTOINCREMENT,
     document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
     role        TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
     content     TEXT NOT NULL,
     citations   TEXT,
     provider    TEXT,
     model       TEXT,
     created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
   );
   CREATE INDEX IF NOT EXISTS chat_messages_document ON chat_messages (document_id, id);`,
  // 7: embeddings for semantic search. Each page is split into overlapping
  // chunks; embedding holds the unit-length vector as raw float32 bytes.
  // model records which embedding model made it (vectors of different
  // models cannot be compared).
  `CREATE TABLE IF NOT EXISTS document_chunks (
     id          INTEGER PRIMARY KEY AUTOINCREMENT,
     document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
     page_number INTEGER NOT NULL,
     text        TEXT NOT NULL,
     embedding   BLOB NOT NULL,
     model       TEXT NOT NULL
   );
   CREATE INDEX IF NOT EXISTS document_chunks_document ON document_chunks (document_id);`,
];

/** Applies pending migrations, each in its own transaction. */
function migrate(database: Database.Database): void {
  const current = database.pragma("user_version", { simple: true }) as number;

  for (let version = current; version < MIGRATIONS.length; version++) {
    database.transaction(() => {
      database.exec(MIGRATIONS[version]);
      database.pragma(`user_version = ${version + 1}`);
    })();
  }
}
