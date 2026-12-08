import "server-only";
import type { DocumentPage } from "@/lib/documents";

/**
 * Stops untrusted text from closing our <document> wrapper early, which would
 * make the rest of the text look like it is outside the document.
 */
export function neutralizeTags(text: string): string {
  return text.replace(/<(\s*\/?\s*document)/gi, "‹$1");
}

/** Formats pages for a prompt, each starting with a [Page N] marker. */
export function formatPages(pages: DocumentPage[]): string {
  return pages
    .map((page) => `[Page ${page.pageNumber}]\n${neutralizeTags(page.text)}`)
    .join("\n\n");
}
