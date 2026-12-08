import "server-only";
import { z } from "zod";
import { AIProviderError, type AIProvider } from "@/lib/ai/types";
import { readLines } from "@/lib/ndjson";

// Local models on a laptop CPU can be slow, especially on the first call
// while the model is loaded into memory.
const TIMEOUT_MS = 5 * 60 * 1000;
const RETRY_DELAY_MS = 1000;

// One line of Ollama's streamed answer (NDJSON). Only the fields we use;
// anything unexpected fails validation.
const chatChunkSchema = z.object({
  message: z.object({ content: z.string() }).optional(),
  done: z.boolean().optional(),
  done_reason: z.string().optional(),
  error: z.string().optional(),
});

// Conservative estimate for mixed-language text; real tokenizers vary.
const CHARS_PER_TOKEN = 3;
// Tokens reserved for chat formatting around the messages.
const TEMPLATE_OVERHEAD_TOKENS = 256;
// Largest answer we ever request; reserved inside the context window.
const OLLAMA_MAX_OUTPUT_TOKENS = 1024;

export function createOllamaProvider(config: {
  baseUrl: string;
  model: string;
  numCtx: number;
}): AIProvider {
  // The base URL comes from server config, never from user input.
  const chatUrl = new URL("/api/chat", config.baseUrl);

  return {
    name: "ollama",
    model: config.model,
    // Prompt and answer share the context window (num_ctx).
    maxPromptChars:
      (config.numCtx - OLLAMA_MAX_OUTPUT_TOKENS - TEMPLATE_OVERHEAD_TOKENS) * CHARS_PER_TOKEN,

    async generate({ system, history = [], prompt, maxOutputTokens, signal, onText }) {
      const timeout = AbortSignal.timeout(TIMEOUT_MS);
      const requestInit: RequestInit = {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: config.model,
          messages: [
            { role: "system", content: system },
            ...history,
            { role: "user", content: prompt },
          ],
          // Always streamed: lets callers show the answer while it is written.
          stream: true,
          options: {
            num_ctx: config.numCtx,
            num_predict: Math.min(maxOutputTokens, OLLAMA_MAX_OUTPUT_TOKENS),
          },
        }),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      };

      let response: Response;
      try {
        response = await fetch(chatUrl, requestInit);
        // Ollama's model process can crash while loading a model (e.g. a GPU
        // driver error) and answers 5xx; the next attempt usually succeeds.
        if (response.status >= 500) {
          const detail = await response.text().catch(() => "");
          console.warn(`Ollama returned ${response.status}, retrying once:`, detail.slice(0, 300));
          await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
          response = await fetch(chatUrl, requestInit);
        }
      } catch (error) {
        if (signal?.aborted) throw error; // cancelled by the caller
        if (timeout.aborted) {
          throw new AIProviderError(
            "Ollama took too long to answer. Long documents are slow on a CPU; try a smaller model (OLLAMA_MODEL) or Claude.",
            504,
            { cause: error },
          );
        }
        throw new AIProviderError(
          "Could not reach Ollama. Is it running (ollama serve)?",
          503,
          { cause: error },
        );
      }

      if (!response.ok) {
        // Ollama answers 404 when the model is not pulled yet.
        const detail = await response.text().catch(() => "");
        throw new AIProviderError(
          response.status === 404
            ? `Ollama model "${config.model}" is not installed (ollama pull ${config.model}).`
            : `Ollama error (${response.status}).`,
          502,
          { cause: new Error(detail.slice(0, 500)) },
        );
      }

      let content = "";
      let finished = false;
      let doneReason: string | undefined;
      try {
        for await (const line of readLines(response.body!)) {
          const parsed = chatChunkSchema.safeParse(JSON.parse(line));
          if (!parsed.success) {
            throw new AIProviderError("Ollama returned an unexpected response.", 502, {
              cause: parsed.error,
            });
          }
          const chunk = parsed.data;
          // Errors after the stream started (e.g. the model process crashed).
          if (chunk.error) {
            throw new AIProviderError("Ollama stopped while answering.", 502, {
              cause: new Error(chunk.error.slice(0, 500)),
            });
          }
          const delta = chunk.message?.content ?? "";
          if (delta) {
            content += delta;
            onText?.(delta);
          }
          if (chunk.done) {
            finished = true;
            doneReason = chunk.done_reason;
            break;
          }
        }
      } catch (error) {
        if (error instanceof AIProviderError || signal?.aborted) throw error;
        if (timeout.aborted) {
          throw new AIProviderError("Ollama took too long to answer.", 504, { cause: error });
        }
        throw new AIProviderError("Ollama returned an unexpected response.", 502, { cause: error });
      }

      if (!finished) {
        throw new AIProviderError("Ollama's answer ended unexpectedly.", 502);
      }
      if (doneReason === "length") {
        throw new AIProviderError("The AI answer was cut off because it was too long.");
      }

      const text = content.trim();
      if (!text) throw new AIProviderError("The AI model returned an empty answer.");
      return text;
    },
  };
}
