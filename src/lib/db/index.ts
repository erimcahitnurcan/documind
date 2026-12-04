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

/** Creates tables if they do not exist yet. Safe to run on every start. */
function migrate(database: Database.Database): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS documents (
      id            TEXT PRIMARY KEY,
      original_name TEXT NOT NULL,
      stored_name   TEXT NOT NULL UNIQUE,
      size_bytes    INTEGER NOT NULL,
      created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
  `);
}
