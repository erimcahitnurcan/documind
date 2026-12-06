import "server-only";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
// Loading the worker module here makes pdf.js parse on the main thread
// (it registers itself on globalThis.pdfjsWorker). On the server this avoids
// loading a separate worker file, which breaks once the code is bundled.
import "pdfjs-dist/legacy/build/pdf.worker.mjs";

export type ParsedPdf = {
  pageCount: number;
  /** Plain text of each page; index 0 is page 1. Empty for image-only pages. */
  pages: string[];
};

/**
 * Parses a PDF with pdf.js and extracts the text of every page.
 * Throws if the bytes are not a readable PDF (corrupt, truncated, encrypted).
 */
export async function parsePdf(data: Uint8Array): Promise<ParsedPdf> {
  const loadingTask = getDocument({
    // pdf.js may take ownership of the buffer, so pass a copy.
    data: data.slice(),
    // Fonts are not needed for text extraction.
    disableFontFace: true,
    // Only log errors, not warnings about unusual but readable PDFs.
    verbosity: 0,
  });

  try {
    const pdf = await loadingTask.promise;
    const pages: string[] = [];

    // Sequential on purpose: keeps memory flat for large documents.
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();

      let text = "";
      for (const item of content.items) {
        // Marked-content entries carry no text, only structure.
        if (!("str" in item)) continue;
        text += item.str + (item.hasEOL ? "\n" : "");
      }
      pages.push(normalizeText(text));
      page.cleanup();
    }

    return { pageCount: pdf.numPages, pages };
  } finally {
    await loadingTask.destroy();
  }
}

/** Collapses runs of spaces and blank lines left over from PDF layout. */
function normalizeText(text: string): string {
  return text
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
