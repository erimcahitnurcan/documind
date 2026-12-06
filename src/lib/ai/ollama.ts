import "server-only";
import { z } from "zod";
import { AIProviderError, type AIProvider } from "@/lib/ai/types";

// Local models on a laptop CPU can be slow, especially on the first call
// while the model is loaded into memory.
const TIMEOUT_MS = 5 * 60 * 1000;

// Only the fields we use; anything unexpected fails validation.
const chatResponseSchema = z.object({
  message: z.object({ content: z.string() }),
  done_reason: z.string().optional(),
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

    async generate({ system, prompt, maxOutputTokens, signal }) {
      const timeout = AbortSignal.timeout(TIMEOUT_MS);
      let response: Response;
      try {
        response = await fetch(chatUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model: config.model,
            messages: [
              { role: "system", content: system },
              { role: "user", content: prompt },
            ],
            stream: false,
            options: {
              num_ctx: config.numCtx,
              num_predict: Math.min(maxOutputTokens, OLLAMA_MAX_OUTPUT_TOKENS),
            },
          }),
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        });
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

      const parsed = chatResponseSchema.safeParse(await response.json().catch(() => null));
      if (!parsed.success) {
        throw new AIProviderError("Ollama returned an unexpected response.", 502, {
          cause: parsed.error,
        });
      }
      if (parsed.data.done_reason === "length") {
        throw new AIProviderError("The AI answer was cut off because it was too long.");
      }

      const text = parsed.data.message.content.trim();
      if (!text) throw new AIProviderError("The AI model returned an empty answer.");
      return text;
    },
  };
}
