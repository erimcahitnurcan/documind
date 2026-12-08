import { NextResponse, connection } from "next/server";
import { z } from "zod";
import { AIProviderError, getAIProvider } from "@/lib/ai";
import { answerQuestion, type ChatAnswer } from "@/lib/chat";
import { clearMessages, listMessages, saveExchange } from "@/lib/chat-messages";
import { CHAT_STREAM_CONTENT_TYPE, type ChatStreamEvent } from "@/lib/chat-stream";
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

/**
 * POST /api/documents/:id/chat — ask a question: JSON body { "question": "..." }.
 * With `Accept: application/x-ndjson` the answer is streamed as it is
 * generated (see chat-stream.ts); otherwise one JSON response is returned.
 */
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
  let streaming = false;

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
    const ask = (signal: AbortSignal, onText?: (delta: string) => void) =>
      answerQuestion({
        documentId: id,
        pages,
        question,
        previousMessages: listMessages(id),
        provider,
        signal,
        onText,
      });
    const save = (answer: ChatAnswer) =>
      saveExchange(id, question, {
        content: answer.content,
        citations: answer.citations,
        provider: provider.name,
        model: provider.model,
      });

    if (request.headers.get("accept")?.includes(CHAT_STREAM_CONTENT_TYPE)) {
      // From here on the stream owns the lock and releases it when it ends.
      streaming = true;
      return streamAnswer(id, request.signal, async (signal, send) => {
        const answer = await ask(signal, (text) => send({ type: "delta", text }));
        send({ type: "done", messages: save(answer), strategy: answer.strategy });
      });
    }

    const answer = await ask(request.signal);
    return NextResponse.json({ messages: save(answer), strategy: answer.strategy }, { status: 201 });
  } catch (error) {
    if (error instanceof AIProviderError) {
      logAIError(id, error);
      return errorResponse(error.status, error.message);
    }
    if (request.signal.aborted) return errorResponse(499, "Request cancelled");
    throw error;
  } finally {
    if (!streaming) inProgress.delete(id);
  }
}

/**
 * Runs `work` while streaming its events as NDJSON. Errors after this point
 * cannot change the HTTP status any more, so they are sent as an "error"
 * event. Nothing is saved unless the answer completes.
 */
function streamAnswer(
  id: string,
  requestSignal: AbortSignal,
  work: (signal: AbortSignal, send: (event: ChatStreamEvent) => void) => Promise<void>,
): Response {
  const encoder = new TextEncoder();
  // Stops the AI request when the client disconnects or presses Stop.
  const cancelled = new AbortController();
  const signal = AbortSignal.any([requestSignal, cancelled.signal]);

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: ChatStreamEvent) => {
        if (signal.aborted) return;
        try {
          controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
        } catch {
          // The stream was closed by the client.
        }
      };
      try {
        await work(signal, send);
      } catch (error) {
        if (signal.aborted) {
          // Cancelled: nothing to report, the partial answer is not saved.
        } else if (error instanceof AIProviderError) {
          logAIError(id, error);
          send({ type: "error", error: error.message, status: error.status });
        } else {
          console.error(`Chat failed for document ${id}:`, error);
          send({ type: "error", error: "Something went wrong while answering.", status: 500 });
        }
      } finally {
        inProgress.delete(id);
        try {
          controller.close();
        } catch {
          // Already closed.
        }
      }
    },
    cancel() {
      cancelled.abort();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": `${CHAT_STREAM_CONTENT_TYPE}; charset=utf-8`,
      // no-transform: compression would buffer the small pieces.
      "Cache-Control": "no-store, no-transform",
      // Tells nginx-style reverse proxies not to buffer the stream.
      "X-Accel-Buffering": "no",
    },
  });
}

function logAIError(id: string, error: AIProviderError) {
  const cause = error.cause instanceof Error ? error.cause.message : error.cause;
  console.error(`Chat failed for document ${id}: ${error.message}`, cause ?? "");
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
