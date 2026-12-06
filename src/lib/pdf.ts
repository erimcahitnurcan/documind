import "server-only";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
// Loading the worker module here makes pdf.js parse on the main thread
// (it registers itself on globalThis.pdfjsWorker). On the server this avoids
// loading a separate worker file, which breaks once the code is bundled.
import "pdfjs-dist/legacy/build/pdf.worker.mjs";

/**
 * Parses a PDF with pdf.js and returns its page count.
 * Throws if the bytes are not a readable PDF (corrupt, truncated, encrypted).
 */
export async function getPdfPageCount(data: Uint8Array): Promise<number> {
  const loadingTask = getDocument({
    // pdf.js may take ownership of the buffer, so pass a copy.
    data: data.slice(),
    // Fonts are not needed for counting pages.
    disableFontFace: true,
    // Only log errors, not warnings about unusual but readable PDFs.
    verbosity: 0,
  });

  try {
    const pdf = await loadingTask.promise;
    return pdf.numPages;
  } finally {
    await loadingTask.destroy();
  }
}
