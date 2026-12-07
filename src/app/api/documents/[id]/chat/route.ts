import { NextResponse, connection } from "next/server";
import { z } from "zod";
import { AIProviderError, getAIProvider } from "@/lib/ai";
import { answerQuestion } from "@/lib/chat";
import { clearMessages, listMessages, saveExchange } from "@/lib/chat-messages";
import { getDocumentPages } from "@/lib/document-text";
import { getDocumentRow, isValidDocumentId } from "@/lib/documents";

const MAX_BODY_BYTES = 16 * 1024;

const bodySchema = z.object({
  question: z.string().trim().min(1, "Question is empty").max(2000, "Question is too long (max 2000 characters)"),
});

function errorResponse(status: number, message: string) {
  return NextResponse.json({ error: message }, { status });
}

// Documents with a question being answered right now. One at a time per
// document keeps the history in order and bounds AI usage.
const inProgress = new Set<string>();

/** GET /api/documents/:id/chat — chat history, oldest first. */
export async function GET(_request: Request, ctx: RouteContext<"/api/documents/[id]/chat">) {
  await connection();
  const { id } = await ctx.params;
  if (!isValidDocumentId(id)) return errorResponse(400, "Invalid document id");
  if (!getDocumentRow(id)) return errorResponse(404, "Document not found");

  return NextResponse.json({ messages: listMessages(id) });
}

/** POST /api/documents/:id/chat — ask a question: JSON body { "question": "..." }. */
export async function POST(request: Request, ctx: RouteContext<"/api/documents/[id]/chat">) {
  const { id } = await ctx.params;
  if (!isValidDocumentId(id)) return errorResponse(400, "Invalid document id");

  // Requiring JSON also means a plain HTML form on another site cannot post here.
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return errorResponse(415, "Expected application/json");
  }
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) {
    return errorResponse(413, "Request body is too large");
  }

  let raw: unknown;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY_BYTES) return errorResponse(413, "Request body is too large");
    raw = JSON.parse(text);
  } catch {
    return errorResponse(400, "Invalid JSON");
  }
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) return errorResponse(400, parsed.error.issues[0].message);
  const { question } = parsed.data;

  const row = getDocumentRow(id);
  if (!row) return errorResponse(404, "Document not found");

  if (inProgress.has(id)) {
    return errorResponse(409, "Another question about this document is still being answered");
  }
  inProgress.add(id);

  try {
    const pages = await getDocumentPages(row);
    if (!pages) {
      console.error(`Chat: stored file missing for document ${id}`);
      return errorResponse(404, "Document file not found");
    }
    if (!pages.some((page) => page.text.trim())) {
      return errorResponse(
        422,
        "No text found in this PDF. Scanned documents (images only) are not supported yet.",
      );
    }

    const provider = getAIProvider();
    const answer = await answerQuestion({
      documentId: id,
      pages,
      question,
      previousMessages: listMessages(id),
      provider,
      signal: request.signal,
    });
    const messages = saveExchange(id, question, {
      content: answer.content,
      citations: answer.citations,
      provider: provider.name,
      model: provider.model,
    });
    return NextResponse.json({ messages, strategy: answer.strategy }, { status: 201 });
  } catch (error) {
    if (error instanceof AIProviderError) {
      const cause = error.cause instanceof Error ? error.cause.message : error.cause;
      console.error(`Chat failed for document ${id}: ${error.message}`, cause ?? "");
      return errorResponse(error.status, error.message);
    }
    if (request.signal.aborted) return errorResponse(499, "Request cancelled");
    throw error;
  } finally {
    inProgress.delete(id);
  }
}

/** DELETE /api/documents/:id/chat — clear the chat history. */
export async function DELETE(_request: Request, ctx: RouteContext<"/api/documents/[id]/chat">) {
  const { id } = await ctx.params;
  if (!isValidDocumentId(id)) return errorResponse(400, "Invalid document id");
  if (!getDocumentRow(id)) return errorResponse(404, "Document not found");
  if (inProgress.has(id)) {
    return errorResponse(409, "A question about this document is still being answered");
  }

  clearMessages(id);
  return new NextResponse(null, { status: 204 });
}
