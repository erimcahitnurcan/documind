"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";

type DocumentInfo = {
  id: string;
  originalName: string;
  sizeBytes: number;
  pageCount: number | null;
  createdAt: string;
};

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function readError(response: Response): Promise<string> {
  const body = await response.json().catch(() => null);
  return body?.error ?? `Request failed (${response.status})`;
}

async function fetchDocuments(): Promise<DocumentInfo[]> {
  const response = await fetch("/api/documents", { cache: "no-store" });
  if (!response.ok) throw new Error(await readError(response));
  const body = (await response.json()) as { documents: DocumentInfo[] };
  return body.documents;
}

/** Upload form and list of uploaded PDFs. */
export function DocumentLibrary() {
  const [documents, setDocuments] = useState<DocumentInfo[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchDocuments()
      .then(setDocuments)
      .catch((e: Error) => setError(e.message));
  }, []);

  async function refresh() {
    setDocuments(await fetchDocuments());
  }

  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/documents", {
        method: "POST",
        body: new FormData(form),
      });
      if (!response.ok) throw new Error(await readError(response));
      form.reset();
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(doc: DocumentInfo) {
    if (!window.confirm(`Delete "${doc.originalName}"?`)) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/documents/${doc.id}`, { method: "DELETE" });
      if (!response.ok) throw new Error(await readError(response));
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-6">
      <form onSubmit={handleUpload} className="flex flex-wrap items-center gap-3 rounded-lg border p-4">
        <input
          type="file"
          name="file"
          accept="application/pdf,.pdf"
          required
          className="text-sm"
        />
        <button
          type="submit"
          disabled={busy}
          className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {busy ? "Working…" : "Upload PDF"}
        </button>
      </form>

      {error && (
        <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-700">
          {error}
        </p>
      )}

      {documents === null ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : documents.length === 0 ? (
        <p className="text-sm text-gray-500">No documents yet. Upload your first PDF.</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {documents.map((doc) => (
            <li key={doc.id} className="flex items-center justify-between gap-4 p-4">
              <div className="min-w-0">
                <Link
                  href={`/documents/${doc.id}`}
                  className="block truncate font-medium text-blue-700 hover:underline"
                >
                  {doc.originalName}
                </Link>
                <p className="text-sm text-gray-500">
                  {doc.pageCount !== null && `${doc.pageCount} ${doc.pageCount === 1 ? "page" : "pages"} · `}
                  {formatSize(doc.sizeBytes)} · {new Date(doc.createdAt).toLocaleString()}
                </p>
              </div>
              <button
                onClick={() => handleDelete(doc)}
                disabled={busy}
                className="text-sm text-red-600 hover:underline disabled:opacity-50"
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
