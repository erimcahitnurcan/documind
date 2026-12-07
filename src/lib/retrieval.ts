import "server-only";
import { getDb } from "@/lib/db";
import type { DocumentPage } from "@/lib/documents";

// Common words that carry no meaning for search (English, German, Turkish).
// Without this, "what is the ..." would match almost every page.
const STOPWORDS = new Set(
  `a about an and are as at be but by can could did do does explain for from had has have how i if in into is it
  its me my no not of on or our please should so tell than that the their them then there these
  they this to was we were what when where which who why will with would you your
  aber als am an auch auf aus bei bin bis das dass dem den der des die du ein eine einem einen
  einer eines er es für hat ich ihr im in ist ja kann mit nach nicht noch nur oder sie sind so
  über um und uns von vor war was welche wer wie wir wird zu zum zur
  acaba ama bana bir bu bunu da daha de diye en gibi hangi her ile için kadar ki mi mu mı mü
  nasıl ne neden nedir nerede o olan olarak sen şu ve veya ya`.split(/\s+/),
);

const MAX_TERMS = 20;
// How many candidate pages to fetch from the index before applying the budget.
const MAX_CANDIDATES = 50;

export type RetrievalResult = {
  /** Selected pages, in page order. */
  pages: DocumentPage[];
  /** How the pages were chosen (useful for debugging and the UI). */
  strategy: "whole-document" | "search" | "first-pages";
};

/**
 * Chooses the pages that are sent to the model for a question, within a
 * character budget:
 *
 * 1. If the whole document fits, use all of it (best answers for short PDFs).
 * 2. Otherwise rank pages by keyword relevance (FTS5 / BM25) and take the
 *    best ones that fit.
 * 3. If no page matches (e.g. a vague question), use the first pages.
 */
export function retrievePages(
  documentId: string,
  allPages: DocumentPage[],
  question: string,
  maxChars: number,
): RetrievalResult {
  const withText = allPages.filter((page) => page.text.trim());
  const totalChars = withText.reduce((sum, page) => sum + page.text.length, 0);
  if (totalChars <= maxChars) {
    return { pages: withText, strategy: "whole-document" };
  }

  const ftsQuery = buildFtsQuery(question);
  if (ftsQuery) {
    const ranked = searchPages(documentId, ftsQuery, MAX_CANDIDATES);
    const selected = takeWithinBudget(ranked, maxChars);
    if (selected.length > 0) {
      return { pages: sortByPage(selected), strategy: "search" };
    }
  }

  return { pages: takeWithinBudget(withText, maxChars), strategy: "first-pages" };
}

/** Pages of one document matching the query, best match first. */
function searchPages(documentId: string, ftsQuery: string, limit: number): DocumentPage[] {
  return getDb()
    .prepare(
      `SELECT p.page_number AS pageNumber, p.text
       FROM document_pages_fts
       JOIN document_pages p ON p.rowid = document_pages_fts.rowid
       WHERE document_pages_fts MATCH ? AND p.document_id = ?
       ORDER BY bm25(document_pages_fts)
       LIMIT ?`,
    )
    .all(ftsQuery, documentId, limit) as DocumentPage[];
}

/**
 * Turns a free-text question into a safe FTS5 query. User input is never
 * passed to MATCH directly: FTS5 has its own syntax (AND, NEAR, quotes, *),
 * so a stray quote would cause an error. Each word is quoted as a literal
 * phrase and the words are combined with OR; BM25 ranks pages that contain
 * more (and rarer) words higher.
 */
export function buildFtsQuery(question: string): string | null {
  const words = question.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const terms = [...new Set(words)]
    .filter((word) => word.length >= 2 && !STOPWORDS.has(word))
    .slice(0, MAX_TERMS);
  if (terms.length === 0) return null;

  // Longer words also match as a prefix, so "panel" finds "panels".
  return terms.map((term) => `"${term}"${term.length >= 4 ? "*" : ""}`).join(" OR ");
}

/** Takes pages in the given order while they fit into the budget. */
function takeWithinBudget(pages: DocumentPage[], maxChars: number): DocumentPage[] {
  const selected: DocumentPage[] = [];
  let used = 0;
  for (const page of pages) {
    if (!page.text.trim()) continue;
    if (used + page.text.length > maxChars) {
      // A single page longer than the whole budget is cut rather than skipped.
      if (selected.length === 0) {
        selected.push({ ...page, text: page.text.slice(0, maxChars) });
      }
      continue;
    }
    selected.push(page);
    used += page.text.length;
  }
  return selected;
}

function sortByPage(pages: DocumentPage[]): DocumentPage[] {
  return [...pages].sort((a, b) => a.pageNumber - b.pageNumber);
}
