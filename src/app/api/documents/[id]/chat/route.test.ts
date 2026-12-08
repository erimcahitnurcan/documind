import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AIProvider, GenerateRequest } from "@/lib/ai";
import { listMessages } from "@/lib/chat-messages";
import type { ChatStreamEvent } from "@/lib/chat-stream";
import { readLines } from "@/lib/ndjson";
import { fakeProvider, insertTestDocument } from "../../../../../../test/helpers";

// The route asks getAIProvider() for the model; tests swap in a fake.
let provider: AIProvider;
vi.mock("@/lib/ai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/ai")>()),
  getAIProvider: () => provider,
}));

const { POST, DELETE } = await import("./route");
const { AIProviderError } = await import("@/lib/ai");

const ctx = (id: string) => ({ params: Promise.resolve({ id }) }) as RouteContext<"/api/documents/[id]/chat">;

function ask(id: string, question: string, stream = true) {
  return POST(
    new Request(`http://localhost/api/documents/${id}/chat`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(stream && { accept: "application/x-ndjson" }),
      },
      body: JSON.stringify({ question }),
    }),
    ctx(id),
  );
}

async function readEvents(response: Response): Promise<ChatStreamEvent[]> {
  const events: ChatStreamEvent[] = [];
  for await (const line of readLines(response.body!)) events.push(JSON.parse(line));
  return events;
}

/** A provider that streams the answer in pieces through onText. */
function streamingProvider(pieces: string[]) {
  return fakeProvider((request: GenerateRequest) => {
    for (const piece of pieces) request.onText?.(piece);
    return pieces.join("");
  });
}

let id: string;
beforeEach(() => {
  id = insertTestDocument(["Opening hours: 9 to 20.", "Fees: 5 euros."]);
});
afterEach(() => vi.restoreAllMocks());

describe("POST /api/documents/:id/chat (streaming)", () => {
  it("streams the pieces, then saves and returns the exchange", async () => {
    provider = streamingProvider(["Open 9", " to 20", " (p. 1)."]);
    const response = await ask(id, "When is it open?");

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/x-ndjson");
    expect(response.headers.get("cache-control")).toContain("no-transform");

    const events = await readEvents(response);
    expect(events.filter((e) => e.type === "delta").map((e) => e.type === "delta" && e.text)).toEqual([
      "Open 9",
      " to 20",
      " (p. 1).",
    ]);
    const done = events.at(-1)!;
    expect(done.type).toBe("done");
    if (done.type !== "done") return;
    expect(done.messages.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(done.messages[1]).toMatchObject({ content: "Open 9 to 20 (p. 1).", citations: [1] });
    expect(listMessages(id)).toHaveLength(2);
  });

  it("reports a failure as an error event and saves nothing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    provider = fakeProvider((request) => {
      request.onText?.("Partial");
      throw new AIProviderError("Ollama stopped while answering.", 502);
    });

    const events = await readEvents(await ask(id, "When is it open?"));

    expect(events.at(-1)).toEqual({ type: "error", error: "Ollama stopped while answering.", status: 502 });
    expect(listMessages(id)).toHaveLength(0);
  });

  it("does not leak details of unexpected errors", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    provider = fakeProvider(() => {
      throw new Error("secret internal detail");
    });

    const events = await readEvents(await ask(id, "When is it open?"));

    expect(events.at(-1)).toEqual({ type: "error", error: "Something went wrong while answering.", status: 500 });
    expect(JSON.stringify(events)).not.toContain("secret");
  });

  it("keeps one question per document at a time and unlocks when the stream ends", async () => {
    let finish!: () => void;
    const gate = new Promise<void>((resolve) => (finish = resolve));
    provider = {
      ...fakeProvider(),
      async generate(request) {
        request.onText?.("Wait");
        await gate;
        return "Done (p. 1).";
      },
    };

    const first = await ask(id, "First?");
    const events = readEvents(first);

    expect((await ask(id, "Second?")).status).toBe(409);
    expect((await DELETE(new Request("http://localhost"), ctx(id))).status).toBe(409);

    finish();
    expect((await events).at(-1)?.type).toBe("done");
    expect((await DELETE(new Request("http://localhost"), ctx(id))).status).toBe(204);
  });

  it("stops the AI request and saves nothing when the client cancels", async () => {
    let aiSignal: AbortSignal | undefined;
    provider = {
      ...fakeProvider(),
      generate(request) {
        aiSignal = request.signal;
        request.onText?.("Partial");
        // Never finishes on its own: only the abort ends it.
        return new Promise((_, reject) =>
          request.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError"))),
        );
      },
    };

    const response = await ask(id, "When is it open?");
    const reader = response.body!.getReader();
    await reader.read(); // first piece arrived
    await reader.cancel();

    await vi.waitFor(() => expect(aiSignal?.aborted).toBe(true));
    // Unlocked again, nothing saved.
    await vi.waitFor(async () =>
      expect((await DELETE(new Request("http://localhost"), ctx(id))).status).toBe(204),
    );
    expect(listMessages(id)).toHaveLength(0);
  });
});

describe("POST /api/documents/:id/chat (JSON)", () => {
  it("still answers with one JSON response without the NDJSON Accept header", async () => {
    provider = streamingProvider(["Fees are 5 euros (p. 2)."]);
    const response = await ask(id, "Fees?", false);

    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.messages[1]).toMatchObject({ content: "Fees are 5 euros (p. 2).", citations: [2] });
  });

  it("rejects an empty question before calling the model", async () => {
    provider = fakeProvider();
    const response = await ask(id, "   ");
    expect(response.status).toBe(400);
    expect((provider as ReturnType<typeof fakeProvider>).requests).toHaveLength(0);
  });
});
