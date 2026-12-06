import { NextResponse } from "next/server";
import { getDocumentRow, isValidDocumentId } from "@/lib/documents";
import { readFile } from "@/lib/storage";

function errorResponse(status: number, message: string) {
  return NextResponse.json({ error: message }, { status });
}

/**
 * Builds a Content-Disposition header that is safe for any file name:
 * an ASCII fallback plus the UTF-8 name encoded per RFC 6266 / RFC 5987.
 */
function contentDisposition(fileName: string): string {
  const asciiFallback = fileName.replace(/[^\x20-\x7e]|["\\]/g, "_");
  const encoded = encodeURIComponent(fileName).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return `inline; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

/** GET /api/documents/:id/file — the PDF file itself. */
export async function GET(
  _request: Request,
  ctx: RouteContext<"/api/documents/[id]/file">
) {
  const { id } = await ctx.params;
  if (!isValidDocumentId(id)) return errorResponse(400, "Invalid document id");

  const row = getDocumentRow(id);
  if (!row) return errorResponse(404, "Document not found");

  const data = await readFile(row.storedName);
  if (!data) {
    console.error(`File missing on disk for document ${id}`);
    return errorResponse(404, "Document file not found");
  }

  return new NextResponse(new Uint8Array(data), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": contentDisposition(row.originalName),
      // Browsers must treat the response as a PDF, never guess another type.
      "X-Content-Type-Options": "nosniff",
      // Personal documents: do not store in shared caches.
      "Cache-Control": "private, no-cache",
    },
  });
}
