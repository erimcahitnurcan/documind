import { describe, expect, it } from "vitest";
import { saveExchange } from "@/lib/chat-messages";
import { getDb } from "@/lib/db";
import { deleteDocument, getPages, listDocuments } from "@/lib/documents";
import { retrievePages } from "@/lib/retrieval";
import { saveSummary } from "@/lib/summaries";
import { insertTestDocument } from "../../test/helpers";

const count = (table: string, documentId: string) =>
  (getDb().prepare(`SELECT count(*) AS c FROM ${table} WHERE document_id = ?`).get(documentId) as {
    c: number;
  }).c;

describe("database", () => {
  it("applies all migrations to a new database", () => {
    const tables = getDb()
      .prepare(`SELECT name FROM sqlite_master WHERE type IN ('table') ORDER BY name`)
      .all()
      .map((row) => (row as { name: string }).name);
    expect(tables).toEqual(
      expect.arrayContaining([
        "chat_messages",
        "document_chunks",
        "document_pages",
        "document_pages_fts",
        "document_summaries",
        "documents",
      ]),
    );
    expect(getDb().pragma("user_version", { simple: true })).toBe(7);
  });
});

describe("documents", () => {
  it("stores page text in page order", () => {
    const id = insertTestDocument(["First page", "", "Third page"]);
    expect(getPages(id)).toEqual([
      { pageNumber: 1, text: "First page" },
      { pageNumber: 2, text: "" },
      { pageNumber: 3, text: "Third page" },
    ]);
  });

  it("never exposes the internal file name in API data", () => {
    const id = insertTestDocument(["x"]);
    const listed = listDocuments().find((doc) => doc.id === id)!;
    expect(Object.keys(listed).sort()).toEqual(
      ["createdAt", "id", "originalName", "pageCount", "sizeBytes"].sort(),
    );
  });

  it("deletes pages, search index, summary and chat together with the document", () => {
    const id = insertTestDocument(["Solar park report", "Battery storage plans"]);
    saveSummary(id, { summary: "S", provider: "ollama", model: "m" });
    saveExchange(id, "Q?", { content: "A (p. 1)", citations: [1], provider: "ollama", model: "m" });
    getDb()
      .prepare(
        `INSERT INTO document_chunks (document_id, page_number, text, embedding, model) VALUES (?, 1, 't', ?, 'm')`,
      )
      .run(id, Buffer.alloc(8));
    const ftsHits = () =>
      getDb().prepare(`SELECT count(*) AS c FROM document_pages_fts WHERE document_pages_fts MATCH 'battery'`).get() as {
        c: number;
      };
    expect(ftsHits().c).toBeGreaterThan(0);

    expect(deleteDocument(id)).toBe(true);

    for (const table of ["document_pages", "document_summaries", "chat_messages", "document_chunks"]) {
      expect(count(table, id), table).toBe(0);
    }
    expect(ftsHits().c).toBe(0);
    expect(deleteDocument(id)).toBe(false);
  });
});

describe("retrievePages (keyword search, embeddings off)", () => {
  const pages = (texts: string[]) => texts.map((text, i) => ({ pageNumber: i + 1, text }));
  const filler = "lorem ipsum ".repeat(40); // ~480 characters per page

  it("sends the whole document when it fits the budget", async () => {
    const texts = ["a b c", "d e f"];
    const id = insertTestDocument(texts);
    const result = await retrievePages({ documentId: id, pages: pages(texts), question: "x", maxChars: 10_000 });
    expect(result.strategy).toBe("whole-document");
    expect(result.pages.map((p) => p.pageNumber)).toEqual([1, 2]);
  });

  it("picks the page that matches the question when the document is too long", async () => {
    const texts = [`Opening hours. ${filler}`, `Fishing rules and licences. ${filler}`, `Budget. ${filler}`];
    const id = insertTestDocument(texts);
    const result = await retrievePages({
      documentId: id,
      pages: pages(texts),
      question: "What are the fishing rules?",
      maxChars: 600,
    });
    expect(result.strategy).toBe("keyword");
    expect(result.pages.map((p) => p.pageNumber)).toEqual([2]);
  });

  it("matches words regardless of accents", async () => {
    const texts = [`Wind. ${filler}`, `Güneş enerjisi paneli. ${filler}`];
    const id = insertTestDocument(texts);
    const result = await retrievePages({ documentId: id, pages: pages(texts), question: "gunes", maxChars: 600 });
    expect(result.pages.map((p) => p.pageNumber)).toEqual([2]);
  });

  it("only searches inside the requested document", async () => {
    const other = insertTestDocument([`Fishing rules. ${filler}`]);
    const texts = [`Opening hours. ${filler}`, `Budget. ${filler}`];
    const id = insertTestDocument(texts);
    const result = await retrievePages({ documentId: id, pages: pages(texts), question: "fishing rules", maxChars: 600 });
    expect(other).not.toBe(id);
    expect(result.strategy).toBe("first-pages");
    expect(result.pages.map((p) => p.pageNumber)).toEqual([1]);
  });

  it("does not fail on FTS5 syntax in the question", async () => {
    const texts = [`One ${filler}`, `Two ${filler}`];
    const id = insertTestDocument(texts);
    await expect(
      retrievePages({ documentId: id, pages: pages(texts), question: '") NEAR(* OR "x', maxChars: 600 }),
    ).resolves.toMatchObject({ strategy: "first-pages" });
  });
});
