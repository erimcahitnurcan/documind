import type { DocumentPage } from "@/lib/documents";

/** A piece of one page; chunks never span pages, so citations stay exact. */
export type Chunk = { pageNumber: number; text: string };

// ~150-200 words: small enough that one embedding stands for one topic,
// large enough to keep sentences together.
const CHUNK_SIZE = 800;
// Repeated text between neighbouring chunks, so a sentence cut at a chunk
// border is still complete in one of them.
const CHUNK_OVERLAP = 120;
// Prefer to cut at a space, but not so early that chunks get tiny.
const MIN_CUT = CHUNK_SIZE * 0.75;

/** Splits every page into overlapping chunks of about CHUNK_SIZE characters. */
export function chunkPages(pages: DocumentPage[]): Chunk[] {
  return pages.flatMap((page) =>
    splitText(page.text.trim()).map((text) => ({ pageNumber: page.pageNumber, text })),
  );
}

function splitText(text: string): string[] {
  if (!text) return [];
  if (text.length <= CHUNK_SIZE) return [text];

  const chunks: string[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + CHUNK_SIZE, text.length);
    if (end < text.length) {
      const space = text.lastIndexOf(" ", end);
      if (space > start + MIN_CUT) end = space;
    }
    chunks.push(text.slice(start, end).trim());
    if (end >= text.length) break;

    // Step back for the overlap, then forward to the next word start.
    start = end - CHUNK_OVERLAP;
    const nextSpace = text.indexOf(" ", start);
    if (nextSpace !== -1 && nextSpace < end) start = nextSpace + 1;
  }
  return chunks.filter(Boolean);
}
