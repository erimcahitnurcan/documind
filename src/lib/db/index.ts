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
