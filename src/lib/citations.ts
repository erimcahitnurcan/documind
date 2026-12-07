// Shared by the server (to check citations) and the browser (to make them
// clickable), so both read page references exactly the same way.

/** Matches page references like (p. 3), (pp. 3-4) or (p. 3, 5). */
export const CITATION_PATTERN = /\(\s*pp?\.\s*([\d\s,–-]+)\)/gi;

// Longest page range accepted from a reference like (pp. 2-40).
const MAX_CITATION_RANGE = 20;

/** Page numbers inside one reference, e.g. "3-4, 7" -> [3, 4, 7]. */
export function parsePageList(list: string): number[] {
  const pages = new Set<number>();
  for (const part of list.split(",")) {
    const [start, end = start] = part.split(/[–-]/).map((n) => Number.parseInt(n, 10));
    if (!Number.isInteger(start) || !Number.isInteger(end) || end < start) continue;
    if (end - start > MAX_CITATION_RANGE) continue;
    for (let page = start; page <= end; page++) pages.add(page);
  }
  return [...pages].sort((a, b) => a - b);
}

/** All pages referenced anywhere in a text, ascending. */
export function extractCitations(text: string): number[] {
  const pages = new Set<number>();
  for (const match of text.matchAll(CITATION_PATTERN)) {
    for (const page of parsePageList(match[1])) pages.add(page);
  }
  return [...pages].sort((a, b) => a - b);
}
