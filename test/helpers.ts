import { randomUUID } from "node:crypto";
import type { AIProvider, GenerateRequest } from "@/lib/ai";
import { createDocument } from "@/lib/documents";

/** Inserts a document with the given page texts and returns its id. */
export function insertTestDocument(pages: string[]): string {
  const id = randomUUID();
  createDocument({
    id,
    originalName: "test.pdf",
    storedName: `${id}.pdf`,
    sizeBytes: 1234,
    pageCount: pages.length,
    pages,
  });
  return id;
}

/**
 * An AIProvider that never calls a model: it records every request and
 * answers with the given function (or a fixed text).
 */
export function fakeProvider(
  answer: string | ((request: GenerateRequest) => string) = "Fake answer.",
  maxPromptChars = 100_000,
): AIProvider & { requests: GenerateRequest[] } {
  const requests: GenerateRequest[] = [];
  return {
    name: "ollama",
    model: "fake-model",
    maxPromptChars,
    requests,
    async generate(request) {
      requests.push(request);
      return typeof answer === "function" ? answer(request) : answer;
    },
  };
}
