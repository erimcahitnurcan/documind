// Events of the streamed chat answer (POST /api/documents/:id/chat with
// `Accept: application/x-ndjson`): one JSON object per line. Shared by the
// route handler and the browser.

import type { ChatMessage } from "@/lib/chat-messages";

export const CHAT_STREAM_CONTENT_TYPE = "application/x-ndjson";

export type ChatStreamEvent =
  /** A piece of the answer. Pieces are shown as plain text while they arrive. */
  | { type: "delta"; text: string }
  /** The answer is complete and saved; `messages` is the new exchange. */
  | { type: "done"; messages: ChatMessage[]; strategy: string }
  /** The answer failed after streaming started; discard the pieces shown. */
  | { type: "error"; error: string; status: number };
