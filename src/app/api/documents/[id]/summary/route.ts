import { NextResponse, connection } from "next/server";
import { AIProviderError, getAIProvider } from "@/lib/ai";
import { getDocumentPages } from "@/lib/document-text";
import { getDocumentRow, isValidDocumentId } from "@/lib/documents";
import { getSummary, saveSummary } from "@/lib/summaries";
import { SummaryError, summarizeDocument } from "@/lib/summarize";

function errorResponse(status: number, message: string) {
  return NextResponse.json({ error: message }, { status });
}

// Documents being summarized right now. Prevents a double click (or a
// script) from starting several slow, possibly paid AI jobs for one document.
const inProgress = new Set<string>();

/** GET /api/documents/:id/summary — the cached summary, or null. */
export async function GET(_request: Request, ctx: RouteContext<"/api/documents/[id]/summary">) {
  await connection();
  const { id } = await ctx.params;
  if (!isValidDocumentId(id)) return errorResponse(400, "Invalid document id");
  if (!getDocumentRow(id)) return errorResponse(404, "Document not found");

  return NextResponse.json({ summary: getSummary(id) ?? null });
}

/** POST /api/documents/:id/summary — generate (or regenerate) the summary. */
export async function POST(request: Request, ctx: RouteContext<"/api/documents/[id]/summary">) {
  const { id } = await ctx.params;
  if (!isValidDocumentId(id)) return errorResponse(400, "Invalid document id");

  const row = getDocumentRow(id);
  if (!row) return errorResponse(404, "Document not found");

  if (inProgress.has(id)) {
    return errorResponse(409, "A summary for this document is already being generated");
  }
  inProgress.add(id);

  try {
    const pages = await getDocumentPages(row);
    if (!pages) {
      console.error(`Summary: stored file missing for document ${id}`);
      return errorResponse(404, "Document file not found");
    }

    const provider = getAIProvider();
    // request.signal aborts when the client disconnects, which stops the AI call.
    const text = await summarizeDocument(pages, provider, request.signal);
    const summary = saveSummary(id, {
      summary: text,
      provider: provider.name,
      model: provider.model,
    });
    return NextResponse.json({ summary }, { status: 201 });
  } catch (error) {
    if (error instanceof SummaryError) return errorResponse(error.status, error.message);
    if (error instanceof AIProviderError) {
      // Provider details may contain request data: log them, don't return them.
      const cause = error.cause instanceof Error ? error.cause.message : error.cause;
      console.error(`Summary failed for document ${id}: ${error.message}`, cause ?? "");
      return errorResponse(error.status, error.message);
    }
    if (request.signal.aborted) {
      return errorResponse(499, "Request cancelled");
    }
    throw error;
  } finally {
    inProgress.delete(id);
  }
}
