import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll } from "vitest";

// Each test file runs in its own worker with a fresh, temporary database and
// upload folder, so tests never touch ./data and never affect each other.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "documind-test-"));
process.env.DATABASE_PATH = path.join(dir, "test.db");
process.env.UPLOAD_DIR = path.join(dir, "uploads");
process.env.AI_PROVIDER = "ollama";
// No Ollama calls from tests: semantic search is off unless a test fakes it.
process.env.EMBEDDING_MODEL = "";

afterAll(() => {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    // On Windows the database file can still be locked by the open
    // connection; the OS temp folder is cleaned up eventually anyway.
  }
});
