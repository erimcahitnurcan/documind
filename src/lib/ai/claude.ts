import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { AIProviderError, type AIProvider } from "@/lib/ai/types";

// Models that support server-side refusal fallbacks. If one of them declines
// a request, the API retries it on a suitable fallback model in the same call.
const FALLBACK_MODELS = new Set([
  "claude-opus-5-5",
  "claude-opus-5",
  "claude-sonnet-5-5",
  "claude-fable-5-2",
  "claude-fable-5-1",
]);

// Current Claude models think before answering, and thinking tokens count
// toward max_tokens. This headroom keeps the visible answer from being cut off.
const THINKING_HEADROOM_TOKENS = 16_000;

// Claude models have a 1M-token context window. We use far less per request
// to keep the cost of one summary predictable (~3-4 characters per token).
const MAX_PROMPT_CHARS = 400_000;

export function createClaudeProvider(config: { apiKey?: string; model: string }): AIProvider {
  const client = new Anthropic({
    apiKey: config.apiKey,
    // Long documents with thinking can take a while; the SDK retries
    // rate limits and server errors on its own (2 retries by default).
    timeout: 5 * 60 * 1000,
  });
  const useFallbacks = FALLBACK_MODELS.has(config.model);

  return {
    name: "claude",
    model: config.model,
    maxPromptChars: MAX_PROMPT_CHARS,

    async generate({ system, history = [], prompt, maxOutputTokens, signal, onText }) {
      let message: Anthropic.Beta.BetaMessage;
      try {
        // Streaming avoids HTTP timeouts on long answers; finalMessage()
        // collects the complete response.
        const stream = client.beta.messages.stream(
          {
            model: config.model,
            max_tokens: maxOutputTokens + THINKING_HEADROOM_TOKENS,
            system,
            messages: [...history, { role: "user", content: prompt }],
            // Thinking is adaptive by default on current models; effort
            // trades answer depth against time and cost.
            output_config: { effort: "medium" },
            ...(useFallbacks && {
              betas: ["server-side-fallback-2026-07-01"],
              fallbacks: "default" as const,
            }),
          },
          { signal },
        );
        // Only answer text is forwarded, never thinking. With server-side
        // fallbacks, text that was already streamed stays valid: a switch to
        // the fallback model continues the same answer on the same stream.
        if (onText) stream.on("text", (delta) => onText(delta));
        message = await stream.finalMessage();
      } catch (error) {
        throw toProviderError(error);
      }

      if (message.stop_reason === "refusal") {
        throw new AIProviderError("The AI model declined to process this document.");
      }
      if (message.stop_reason === "max_tokens") {
        throw new AIProviderError("The AI answer was cut off because it was too long.");
      }

      const text = message.content
        .flatMap((block) => (block.type === "text" ? [block.text] : []))
        .join("")
        .trim();
      if (!text) throw new AIProviderError("The AI model returned an empty answer.");
      return text;
    },
  };
}

/** Maps SDK errors to messages that are safe to show to users. */
function toProviderError(error: unknown): unknown {
  // A cancelled request is not a provider failure; let the caller see it.
  if (error instanceof Anthropic.APIUserAbortError) return error;

  if (error instanceof Anthropic.AuthenticationError) {
    return new AIProviderError("The Claude API key is invalid.", 502, { cause: error });
  }
  if (error instanceof Anthropic.RateLimitError) {
    return new AIProviderError("Claude is rate limited. Try again later.", 503, { cause: error });
  }
  if (error instanceof Anthropic.APIConnectionTimeoutError) {
    return new AIProviderError("Claude took too long to answer.", 504, { cause: error });
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return new AIProviderError("Could not reach the Claude API.", 503, { cause: error });
  }
  if (error instanceof Anthropic.APIError) {
    return new AIProviderError(`Claude API error (${error.status ?? "unknown"}).`, 502, {
      cause: error,
    });
  }
  return error;
}
