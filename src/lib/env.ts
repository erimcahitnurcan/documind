import "server-only";
import { z } from "zod";

/**
 * Server-side environment configuration.
 *
 * - Validated once at startup so misconfiguration fails fast with a clear error.
 * - Imports "server-only" so this module (and any secret) can never be bundled
 *   into client-side JavaScript.
 */
const envSchema = z
  .object({
    AI_PROVIDER: z.enum(["claude", "ollama"]).default("ollama"),

    // Claude (Anthropic API)
    ANTHROPIC_API_KEY: z.string().trim().optional(),
    ANTHROPIC_MODEL: z.string().trim().min(1).default("claude-opus-5-5"),

    // Ollama (local models)
    OLLAMA_BASE_URL: z.url().default("http://localhost:11434"),
    OLLAMA_MODEL: z.string().trim().min(1).default("llama3.1"),
    // Context window in tokens. Ollama's own default is small and silently
    // cuts off long prompts, so set it explicitly. More context = more RAM.
    OLLAMA_NUM_CTX: z.coerce.number().int().min(2048).max(131072).default(8192),
    // Embedding model for semantic search, always run by Ollama (Claude has
    // no embeddings API). Empty string disables semantic search.
    EMBEDDING_MODEL: z.string().trim().default("bge-m3"),

    // Storage
    DATABASE_PATH: z.string().trim().default("./data/documind.db"),
    UPLOAD_DIR: z.string().trim().default("./data/uploads"),
    MAX_UPLOAD_MB: z.coerce.number().int().positive().max(100).default(20),
  })
  .superRefine((env, ctx) => {
    if (env.AI_PROVIDER === "claude" && !env.ANTHROPIC_API_KEY) {
      ctx.addIssue({
        code: "custom",
        path: ["ANTHROPIC_API_KEY"],
        message: "ANTHROPIC_API_KEY is required when AI_PROVIDER=claude",
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

let cachedEnv: Env | undefined;

/**
 * Returns the validated environment. Validation runs lazily on first use
 * (at request time), so `next build` does not require secrets.
 */
export function getEnv(): Env {
  if (cachedEnv) return cachedEnv;

  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    // Print only variable names and messages, never the values.
    const details = parsed.error.issues
      .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid environment configuration:\n${details}`);
  }
  cachedEnv = parsed.data;
  return cachedEnv;
}