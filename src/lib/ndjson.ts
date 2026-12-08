// Newline-delimited JSON (NDJSON) helpers, used on the server (reading
// Ollama's stream) and in the browser (reading the chat stream).

/** Upper bound for one line; protects against a broken or hostile stream. */
const MAX_LINE_CHARS = 1_000_000;

/** Splits a byte stream into non-empty text lines. */
export async function* readLines(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      // stream: true keeps multi-byte characters that are split across chunks.
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      let newline: number;
      while ((newline = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (line) yield line;
      }
      if (done) break;
      // What is left is an incomplete line.
      if (buffer.length > MAX_LINE_CHARS) throw new Error("Stream sent an overlong line");
    }
    if (buffer.trim()) yield buffer.trim();
  } finally {
    // Stops the download when the caller stops early (done, error or abort).
    await reader.cancel().catch(() => {});
  }
}
