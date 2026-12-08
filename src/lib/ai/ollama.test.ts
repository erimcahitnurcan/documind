import { afterEach, describe, expect, it, vi } from "vitest";
import { createOllamaProvider } from "@/lib/ai/ollama";
import { AIProviderError } from "@/lib/ai/types";

const provider = createOllamaProvider({ baseUrl: "http://ollama.test:11434", model: "m", numCtx: 8192 });
const request = { system: "s", prompt: "p", maxOutputTokens: 100 };

/** A fetch Response whose body arrives in the given byte chunks. */
function streamResponse(chunks: (string | Uint8Array)[], status = 200): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(typeof chunk === "string" ? encoder.encode(chunk) : chunk);
      controller.close();
    },
  });
  return new Response(body, { status });
}

const line = (value: object) => JSON.stringify(value) + "\n";

function mockFetch(...responses: Response[]) {
  const fetchMock = vi.fn();
  for (const response of responses) fetchMock.mockResolvedValueOnce(response);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Ollama provider (streaming)", () => {
  it("forwards each piece and returns the whole answer", async () => {
    const text = line({ message: { content: "Open 9 a.m." }, done: false }) +
      line({ message: { content: " (p. 4)" }, done: false }) +
      line({ message: { content: "" }, done: true, done_reason: "stop" });
    // Cut in the middle of a line: the reader must join the parts.
    mockFetch(streamResponse([text.slice(0, 25), text.slice(25)]));

    const pieces: string[] = [];
    const answer = await provider.generate({ ...request, onText: (delta) => pieces.push(delta) });

    expect(pieces).toEqual(["Open 9 a.m.", " (p. 4)"]);
    expect(answer).toBe("Open 9 a.m. (p. 4)");
  });

  it("keeps characters that are split between network chunks", async () => {
    const bytes = new TextEncoder().encode(
      line({ message: { content: "Güneş" }, done: false }) + line({ done: true, done_reason: "stop" }),
    );
    const cut = bytes.indexOf(0xc3) + 1; // inside the two-byte "ü"
    mockFetch(streamResponse([bytes.slice(0, cut), bytes.slice(cut)]));

    expect(await provider.generate(request)).toBe("Güneş");
  });

  it("asks Ollama for a streamed answer", async () => {
    const fetchMock = mockFetch(streamResponse([line({ message: { content: "x" }, done: true, done_reason: "stop" })]));
    await provider.generate(request);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).stream).toBe(true);
  });

  it("fails on an error line in the middle of the stream", async () => {
    mockFetch(streamResponse([line({ message: { content: "Par" }, done: false }), line({ error: "model crashed" })]));
    await expect(provider.generate(request)).rejects.toThrow("Ollama stopped while answering.");
  });

  it("fails when the stream ends without a final message", async () => {
    mockFetch(streamResponse([line({ message: { content: "Partial" }, done: false })]));
    await expect(provider.generate(request)).rejects.toThrow("ended unexpectedly");
  });

  it("fails when the answer was cut off", async () => {
    mockFetch(streamResponse([line({ message: { content: "Long" }, done: true, done_reason: "length" })]));
    await expect(provider.generate(request)).rejects.toThrow("cut off");
  });

  it("fails on invalid JSON with a safe message", async () => {
    mockFetch(streamResponse(["not json\n"]));
    const error = await provider.generate(request).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AIProviderError);
    expect((error as AIProviderError).message).toBe("Ollama returned an unexpected response.");
  });

  it("retries once when Ollama answers 5xx before streaming", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchMock = mockFetch(
      new Response("CUDA error", { status: 500 }),
      streamResponse([line({ message: { content: "ok" }, done: true, done_reason: "stop" })]),
    );
    expect(await provider.generate(request)).toBe("ok");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("explains a missing model", async () => {
    mockFetch(new Response("model not found", { status: 404 }));
    await expect(provider.generate(request)).rejects.toThrow('Ollama model "m" is not installed');
  });
});
