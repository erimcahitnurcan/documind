import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import { getEnv } from "@/lib/env";

function uploadDir(): string {
  return path.resolve(getEnv().UPLOAD_DIR);
}

/**
 * Resolves a stored file name to an absolute path and makes sure it stays
 * inside the upload directory (defense against path traversal).
 */
export function resolveStoredPath(storedName: string): string {
  const dir = uploadDir();
  const fullPath = path.resolve(dir, storedName);
  if (path.dirname(fullPath) !== dir) {
    throw new Error("Invalid stored file path");
  }
  return fullPath;
}

/**
 * Saves file bytes under a server-generated name.
 * The client-supplied file name is never used on disk.
 */
export async function saveFile(id: string, data: Uint8Array): Promise<string> {
  const storedName = `${id}.pdf`;
  await fs.mkdir(uploadDir(), { recursive: true });
  // "wx" fails if the file already exists, so nothing is ever overwritten.
  await fs.writeFile(resolveStoredPath(storedName), data, { flag: "wx" });
  return storedName;
}

export async function deleteFile(storedName: string): Promise<void> {
  await fs.rm(resolveStoredPath(storedName), { force: true });
}
