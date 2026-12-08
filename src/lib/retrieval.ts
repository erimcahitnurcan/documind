import "server-only";
import { getDb } from "@/lib/db";
import { getEmbeddingModel } from "@/lib/ai/embeddings";
import type { DocumentPage } from "@/lib/documents";
import { indexDocument, isIndexed, rankPagesBySimilarity } from "@/lib/semantic-index";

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
  strategy: "whole-document" | "hybrid" | "keyword" | "first-pages";
};

// Reciprocal Rank Fusion constant. 60 is the value from the original paper
// (Cormack et al., 2009); it keeps one list's top hit from dominating.
const RRF_K = 60;

/**
 * Chooses the pages that are sent to the model for a question, within a
 * character budget:
 *
 * 1. If the whole document fits, use all of it (best answers for short PDFs).
 * 2. Otherwise rank pages two ways, by meaning (embeddings) and by keywords
 *    (FTS5 / BM25), merge both rankings and take the best pages that fit.
 *    If embeddings are unavailable (Ollama down, model missing), keyword
 *    ranking alone is used.
 * 3. If neither finds anything, use the first pages.
 */
export async function retrievePages(input: {
  documentId: string;
  pages: DocumentPage[];
  question: string;
  maxChars: number;
  signal?: AbortSignal;
}): Promise<RetrievalResult> {
  const { documentId, question, maxChars, signal } = input;
  const withText = input.pages.filter((page) => page.text.trim());
  const totalChars = withText.reduce((sum, page) => sum + page.text.length, 0);
  if (totalChars <= maxChars) {
    return { pages: withText, strategy: "whole-document" };
  }

  const semantic = await rankBySimilarity(documentId, withText, question, signal);
  // With embeddings, keyword search only adds pages containing ALL words of
  // the question: strong evidence for exact terms (names, numbers, codes)
  // that embeddings handle poorly. Pages matching ANY word are mostly noise
  // next to semantic ranking, so that looser search is only the fallback
  // when embeddings are unavailable. (Measured on a small test set, see README.)
  const ftsQuery = buildFtsQuery(question, semantic.length > 0 ? "all" : "any");
  const keyword = ftsQuery
    ? searchPages(documentId, ftsQuery, MAX_CANDIDATES).map((page) => page.pageNumber)
    : [];

  const ranking = fuseRankings([semantic, keyword]);
  if (ranking.length > 0) {
    const byNumber = new Map(withText.map((page) => [page.pageNumber, page]));
    const ranked = ranking.flatMap((number) => byNumber.get(number) ?? []);
    const selected = takeWithinBudget(ranked, maxChars);
    if (selected.length > 0) {
      return { pages: sortByPage(selected), strategy: semantic.length > 0 ? "hybrid" : "keyword" };
    }
  }

  return { pages: takeWithinBudget(withText, maxChars), strategy: "first-pages" };
}

/**
 * Page numbers ranked by embedding similarity, or [] if semantic search is
 * off or fails. Documents uploaded before indexing existed (or whose
 * background indexing failed) are indexed here first.
 */
async function rankBySimilarity(
  documentId: string,
  pages: DocumentPage[],
  question: string,
  signal?: AbortSignal,
): Promise<number[]> {
  if (!getEmbeddingModel()) return [];
  try {
    if (!isIndexed(documentId)) await indexDocument(documentId, pages);
    return await rankPagesBySimilarity(documentId, question, signal);
  } catch (error) {
    if (signal?.aborted) throw error;
    // Keyword search still works: answer the question instead of failing it.
    console.warn(
      `Semantic search unavailable for document ${documentId}, using keywords only:`,
      error instanceof Error ? error.message : error,
    );
    return [];
  }
}

/**
 * Reciprocal Rank Fusion: each list adds 1 / (k + rank) to a page's score.
 * It merges rankings without comparing their raw scores (cosine similarity
 * and BM25 use different scales), and rewards pages that rank well in both.
 */
export function fuseRankings(rankings: number[][]): number[] {
  const scores = new Map<number, number>();
  for (const ranking of rankings) {
    ranking.forEach((page, index) => {
      scores.set(page, (scores.get(page) ?? 0) + 1 / (RRF_K + index + 1));
    });
  }
  return [...scores.entries()].sort((a, b) => b[1] - a[1]).map(([page]) => page);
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
 * phrase. "any" combines the words with OR (BM25 ranks pages with more and
 * rarer words higher); "all" requires every word on the page.
 */
export function buildFtsQuery(question: string, match: "all" | "any" = "any"): string | null {
  const words = question.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const terms = [...new Set(words)]
    .filter((word) => word.length >= 2 && !STOPWORDS.has(word))
    .slice(0, MAX_TERMS);
  if (terms.length === 0) return null;

  // Longer words also match as a prefix, so "panel" finds "panels".
  // In FTS5, words separated by spaces must all match; OR needs any one.
  return terms
    .map((term) => `"${term}"${term.length >= 4 ? "*" : ""}`)
    .join(match === "all" ? " " : " OR ");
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
