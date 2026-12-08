import "server-only";
import { z } from "zod";
import { AIProviderError } from "@/lib/ai/types";
import { getEnv } from "@/lib/env";

// Embedding is fast compared to text generation, but the first call loads
// the model into memory.
const TIMEOUT_MS = 2 * 60 * 1000;
const RETRY_DELAY_MS = 1000;
// Texts per request: keeps each request short and memory use flat.
const BATCH_SIZE = 16;

const embedResponseSchema = z.object({
  embeddings: z.array(z.array(z.number())).min(1),
});

/**
 * Some embedding models are trained with task prefixes and work noticeably
 * worse without them. Keyed by model name without the ":tag".
 */
const PREFIXES: Record<string, { query: string; document: string }> = {
  "nomic-embed-text": { query: "search_query: ", document: "search_document: " },
};

export type EmbeddingKind = "query" | "document";

/** The configured embedding model, or null if semantic search is disabled. */
export function getEmbeddingModel(): string | null {
  return getEnv().EMBEDDING_MODEL || null;
}

/**
 * Embeds texts with the configured Ollama model. Returns unit-length
 * vectors, so the dot product of two vectors is their cosine similarity.
 */
export async function embedTexts(
  texts: string[],
  kind: EmbeddingKind,
  signal?: AbortSignal,
): Promise<Float32Array[]> {
  const model = getEmbeddingModel();
  if (!model) throw new AIProviderError("Semantic search is disabled (EMBEDDING_MODEL is empty).");

  const prefix = PREFIXES[model.split(":")[0]]?.[kind] ?? "";
  const vectors: Float32Array[] = [];
  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    const batch = texts.slice(i, i + BATCH_SIZE).map((text) => prefix + text);
    const embeddings = await requestEmbeddings(model, batch, signal);
    if (embeddings.length !== batch.length) {
      throw new AIProviderError("Ollama returned the wrong number of embeddings.");
    }
    vectors.push(...embeddings.map(normalize));
  }
  return vectors;
}

async function requestEmbeddings(
  model: string,
  input: string[],
  signal?: AbortSignal,
): Promise<number[][]> {
  const url = new URL("/api/embed", getEnv().OLLAMA_BASE_URL);
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  const init: RequestInit = {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    // truncate: texts longer than the model's context are cut instead of failing.
    body: JSON.stringify({ model, input, truncate: true }),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  };

  let response: Response;
  try {
    response = await fetch(url, init);
    // Ollama's model process can crash while loading (see ollama.ts): retry once.
    if (response.status >= 500) {
      await response.body?.cancel();
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
      response = await fetch(url, init);
    }
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new AIProviderError(
      timeout.aborted ? "Creating embeddings took too long." : "Could not reach Ollama for embeddings.",
      timeout.aborted ? 504 : 503,
      { cause: error },
    );
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new AIProviderError(
      response.status === 404
        ? `Embedding model "${model}" is not installed (ollama pull ${model}).`
        : `Ollama embedding error (${response.status}).`,
      502,
      { cause: new Error(detail.slice(0, 500)) },
    );
  }

  const parsed = embedResponseSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) {
    throw new AIProviderError("Ollama returned an unexpected embedding response.", 502, {
      cause: parsed.error,
    });
  }
  return parsed.data.embeddings;
}

function normalize(values: number[]): Float32Array {
  const vector = Float32Array.from(values);
  let norm = 0;
  for (const value of vector) norm += value * value;
  norm = Math.sqrt(norm);
  if (norm > 0) for (let i = 0; i < vector.length; i++) vector[i] /= norm;
  return vector;
}
