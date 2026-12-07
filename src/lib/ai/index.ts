import "server-only";
import { getEnv } from "@/lib/env";
import { createClaudeProvider } from "@/lib/ai/claude";
import { createOllamaProvider } from "@/lib/ai/ollama";
import type { AIProvider } from "@/lib/ai/types";

export { AIProviderError } from "@/lib/ai/types";
export type { AIProvider, ChatTurn, GenerateRequest } from "@/lib/ai/types";

let provider: AIProvider | undefined;

/** Returns the provider selected by AI_PROVIDER (created once, then reused). */
export function getAIProvider(): AIProvider {
  if (provider) return provider;

  const env = getEnv();
  provider =
    env.AI_PROVIDER === "claude"
      ? createClaudeProvider({ apiKey: env.ANTHROPIC_API_KEY, model: env.ANTHROPIC_MODEL })
      : createOllamaProvider({
          baseUrl: env.OLLAMA_BASE_URL,
          model: env.OLLAMA_MODEL,
          numCtx: env.OLLAMA_NUM_CTX,
        });
  return provider;
}
